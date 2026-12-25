'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { toast } from 'sonner'
import { AlertCircle, Minus, Plus, RefreshCw, ShoppingBag } from 'lucide-react'
import { Logo } from '@/components/logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { createPublicClient } from '@/lib/supabase/public'
import { CustomerNameSchema, CustomerPhoneSchema, normalizePhone } from '@/lib/validation'
import { errorMessage, money, randomId } from '@/lib/format'

export type TableMenuPayload = {
  restaurant: { name: string; gst_rate: number; address: string | null }
  table: { label: string; status?: 'free' | 'occupied' }
  categories: { id: string; name: string }[]
  items: {
    id: string
    category_id: string | null
    name: string
    description: string | null
    price: number
    image_url: string | null
    is_veg: boolean
    food_type?: 'veg' | 'non_veg' | 'egg'
  }[]
}

type CartEntry = { qty: number; instructions: string }

type FoodFilter = 'all' | 'veg' | 'non_veg' | 'egg'

const FOOD_FILTERS: { id: FoodFilter; label: string }[] = [
  { id: 'all', label: 'All types' },
  { id: 'veg', label: 'Veg' },
  { id: 'non_veg', label: 'Non-Veg' },
  { id: 'egg', label: 'Egg' },
]

export function QrMenu({ token, menu }: { token: string; menu: TableMenuPayload }) {
  const router = useRouter()
  const [category, setCategory] = useState<string>('all')
  const [foodFilter, setFoodFilter] = useState<FoodFilter>('all')
  const [cart, setCart] = useState<Record<string, CartEntry>>({})
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState<string>('')
  const [recentOrderCode, setRecentOrderCode] = useState<string | null>(null)
  const isOccupied = menu.table.status === 'occupied'

  useEffect(() => {
    try {
      const savedKey = sessionStorage.getItem(`rf-idem-${token}`)
      setIdempotencyKey(savedKey || randomId())
      if (isOccupied) {
        setRecentOrderCode(sessionStorage.getItem(`rf-table-order-${token}`))
      } else {
        sessionStorage.removeItem(`rf-table-order-${token}`)
        setRecentOrderCode(null)
      }
    } catch {
      setIdempotencyKey(randomId())
    }
  }, [token, isOccupied])

  function resetIdempotencyKey() {
    const nextKey = randomId()
    setIdempotencyKey(nextKey)
    try {
      sessionStorage.setItem(`rf-idem-${token}`, nextKey)
    } catch {
      // Ignore storage failures
    }
    return nextKey
  }

  const filteredItems = useMemo(() => {
    return menu.items.filter((item) => {
      if (category !== 'all' && item.category_id !== category) return false
      const foodType = item.food_type ?? (item.is_veg ? 'veg' : 'non_veg')
      if (foodFilter !== 'all' && foodType !== foodFilter) return false
      return true
    })
  }, [menu.items, category, foodFilter])

  const cartLines = useMemo(() => {
    return menu.items
      .filter((i) => (cart[i.id]?.qty ?? 0) > 0)
      .map((i) => ({ item: i, ...cart[i.id] }))
  }, [menu.items, cart])

  const itemCount = cartLines.reduce((acc, l) => acc + l.qty, 0)
  const subtotal = cartLines.reduce((acc, l) => acc + Number(l.item.price) * l.qty, 0)
  const gst = Math.round(subtotal * Number(menu.restaurant.gst_rate) + Number.EPSILON) / 100
  const total = subtotal + gst

  function setQty(id: string, delta: number) {
    resetIdempotencyKey()
    setCart((prev) => {
      const nextQty = Math.max(0, Math.min(50, (prev[id]?.qty ?? 0) + delta))
      if (nextQty === 0) {
        const copy = { ...prev }
        delete copy[id]
        return copy
      }
      return { ...prev, [id]: { qty: nextQty, instructions: prev[id]?.instructions ?? '' } }
    })
  }

  function setInstructions(id: string, instructions: string) {
    resetIdempotencyKey()
    setCart((prev) => {
      if (!prev[id]) return prev
      return { ...prev, [id]: { ...prev[id], instructions } }
    })
  }

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault()
    if (cartLines.length === 0 || isOccupied) return
    setFormError(null)
    const parsedName = CustomerNameSchema.safeParse(customerName)
    if (!parsedName.success) {
      setFormError(parsedName.error.issues[0].message)
      return
    }
    const parsedPhone = CustomerPhoneSchema.safeParse(customerPhone)
    if (!parsedPhone.success) {
      setFormError(parsedPhone.error.issues[0].message)
      return
    }
    const normalizedPhone = normalizePhone(parsedPhone.data)
    if (!normalizedPhone) {
      setFormError('Enter a valid mobile number (10–15 digits)')
      return
    }
    setSubmitting(true)
    const activeKey = idempotencyKey || resetIdempotencyKey()
    try {
      sessionStorage.setItem(`rf-idem-${token}`, activeKey)
    } catch {
      // Ignore storage failures
    }
    const payload = cartLines.map((l) => ({
      menu_item_id: l.item.id,
      quantity: l.qty,
      instructions: l.instructions.trim() || undefined,
    }))
    const client = createPublicClient()
    let { data, error } = await client.rpc('place_order', {
      p_token: token,
      p_items: payload,
      p_idempotency_key: activeKey,
      p_customer_name: parsedName.data,
      p_notes: notes.trim() || null,
      p_customer_phone: normalizedPhone,
    })
    if (error?.message?.includes('p_customer_phone')) {
      const fb = await client.rpc('place_order', {
        p_token: token,
        p_items: payload,
        p_idempotency_key: activeKey,
        p_customer_name: parsedName.data,
        p_notes: notes.trim() || null,
      })
      data = fb.data
      error = fb.error
    }
    setSubmitting(false)
    if (error || !data) {
      if (error?.message?.includes('active order')) router.refresh()
      return toast.error(errorMessage(error))
    }
    const res = data as { order_code: string; customer_token: string }
    try {
      sessionStorage.setItem(`rf-order-${res.order_code}`, res.customer_token)
      sessionStorage.setItem(`rf-table-order-${token}`, res.order_code)
      sessionStorage.removeItem(`rf-idem-${token}`)
    } catch {
      // Ignore storage failures in private browsing
    }
    toast.success(`Order ${res.order_code} placed!`)
    router.push(`/order/${res.order_code}?token=${encodeURIComponent(res.customer_token)}`)
  }

  return (
    <div className="min-h-screen bg-muted pb-[calc(11.5rem+env(safe-area-inset-bottom))] sm:pb-28">
      <header className="sticky top-0 z-20 border-b bg-secondary text-secondary-foreground">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <Logo className="text-base" />
            <p className="truncate text-xs text-sidebar-foreground">{menu.restaurant.name}</p>
          </div>
          <Badge className="px-3 py-1 text-sm font-bold">Table {menu.table.label}</Badge>
        </div>
      </header>

      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6">
        {isOccupied && (
          <Card className="border-primary/40 bg-accent/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-semibold text-accent-foreground">
                    Table {menu.table.label} currently has an active order
                  </p>
                  <p className="text-xs text-muted-foreground">
                    New orders open once the current bill is paid at the counter and the dish is served.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {recentOrderCode && (
                  <Link href={`/order/${recentOrderCode}`}>
                    <Button size="sm">Track {recentOrderCode}</Button>
                  </Link>
                )}
                <Button variant="outline" size="sm" onClick={() => router.refresh()}>
                  <RefreshCw className="size-3.5" /> Refresh table
                </Button>
              </div>
            </div>
          </Card>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs value={category} onValueChange={setCategory} className="max-w-full overflow-x-auto">
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              {menu.categories.map((c) => (
                <TabsTrigger key={c.id} value={c.id}>
                  {c.name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Food type filter">
            {FOOD_FILTERS.map((f) => (
              <Button
                key={f.id}
                variant={foodFilter === f.id ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFoodFilter(f.id)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">No menu items available in this filter.</Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {filteredItems.map((item) => {
              const qty = cart[item.id]?.qty ?? 0
              return (
                <Card key={item.id} className="flex flex-col justify-between overflow-hidden pt-0">
                  {item.image_url && (
                    <div className="relative aspect-16/10 w-full bg-muted">
                      <Image src={item.image_url} alt={item.name} fill className="object-cover" />
                    </div>
                  )}
                  <CardHeader className="pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="font-semibold">{item.name}</CardTitle>
                      {(() => {
                        const foodType = item.food_type ?? (item.is_veg ? 'veg' : 'non_veg')
                        if (foodType === 'veg') return <Badge variant="outline">Veg</Badge>
                        if (foodType === 'egg') return <Badge className="bg-accent text-accent-foreground">Egg</Badge>
                        return <Badge variant="secondary">Non-Veg</Badge>
                      })()}
                    </div>
                    {item.description && <p className="text-xs text-muted-foreground">{item.description}</p>}
                  </CardHeader>
                  <CardContent className="flex items-center justify-between pt-2">
                    <span className="text-base font-bold">{money(item.price)}</span>
                    {qty === 0 ? (
                      <Button size="sm" disabled={isOccupied} onClick={() => setQty(item.id, 1)}>
                        <Plus className="size-4" /> Add
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button size="icon-sm" variant="outline" onClick={() => setQty(item.id, -1)} aria-label={`Decrease ${item.name}`}>
                          <Minus className="size-3.5" />
                        </Button>
                        <span className="w-6 text-center font-semibold">{qty}</span>
                        <Button size="icon-sm" onClick={() => setQty(item.id, 1)} aria-label={`Increase ${item.name}`}>
                          <Plus className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </main>

      {itemCount > 0 && (
        <div
          data-testid="qr-checkout-bar"
          className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 rounded-2xl border bg-background/95 px-3.5 py-3 shadow-xl backdrop-blur sm:inset-x-0 sm:bottom-0 sm:rounded-none sm:border-x-0 sm:border-b-0 sm:p-4 sm:shadow-lg"
        >
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 sm:gap-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {itemCount} item{itemCount > 1 ? 's' : ''} &middot; {money(total)}
              </p>
              <p className="text-xs text-muted-foreground">Includes {menu.restaurant.gst_rate}% GST</p>
            </div>
            <Button size="lg" className="shrink-0 px-3 sm:px-4" onClick={() => setCheckoutOpen(true)}>
              <ShoppingBag className="size-4" /> Review &amp; order
            </Button>
          </div>
        </div>
      )}

      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-6rem-env(safe-area-inset-bottom))] flex-col overflow-hidden max-sm:top-[calc(50%-2rem)] sm:max-h-[85dvh] sm:max-w-lg">
          <DialogHeader className="shrink-0">
            <DialogTitle>Confirm order &middot; Table {menu.table.label}</DialogTitle>
            <DialogDescription>Review your items and send directly to the kitchen.</DialogDescription>
          </DialogHeader>
          <form onSubmit={placeOrder} className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden pr-1 pb-1">
              <div className="flex flex-col gap-3">
                {cartLines.map(({ item, qty, instructions }) => (
                  <div key={item.id} className="flex flex-col gap-2 rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{money(item.price)} each</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button type="button" size="icon-xs" variant="outline" onClick={() => setQty(item.id, -1)}>
                          <Minus className="size-3" />
                        </Button>
                        <span className="w-5 text-center text-sm font-semibold">{qty}</span>
                        <Button type="button" size="icon-xs" onClick={() => setQty(item.id, 1)}>
                          <Plus className="size-3" />
                        </Button>
                      </div>
                    </div>
                    <Input
                      value={instructions}
                      onChange={(e) => setInstructions(item.id, e.target.value)}
                      placeholder="Cooking preference (optional, e.g. less spicy)"
                      maxLength={200}
                    />
                  </div>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cust-name">Your name *</Label>
                  <Input
                    id="cust-name"
                    required
                    placeholder="e.g. Raja"
                    value={customerName}
                    onChange={(e) => {
                      resetIdempotencyKey()
                      setFormError(null)
                      setCustomerName(e.target.value)
                    }}
                    maxLength={80}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cust-phone">Mobile number *</Label>
                  <Input
                    id="cust-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    placeholder="e.g. 9876543210"
                    value={customerPhone}
                    onChange={(e) => {
                      resetIdempotencyKey()
                      setFormError(null)
                      setCustomerPhone(e.target.value)
                    }}
                    maxLength={20}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cust-notes">Order note (optional)</Label>
                <Textarea
                  id="cust-notes"
                  value={notes}
                  onChange={(e) => {
                    resetIdempotencyKey()
                    setNotes(e.target.value)
                  }}
                  rows={2}
                  maxLength={300}
                />
              </div>
              {formError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {formError}
                </p>
              )}
            </div>

            <DialogFooter className="shrink-0 flex-col gap-3 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:flex-col sm:p-4">
              <dl className="flex w-full flex-col gap-1 text-sm">
                <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div>
                <div className="flex justify-between text-muted-foreground"><dt>GST ({menu.restaurant.gst_rate}%)</dt><dd>{money(gst)}</dd></div>
                <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{money(total)}</dd></div>
              </dl>
              <Button type="submit" size="lg" className="w-full" disabled={submitting || isOccupied || cartLines.length === 0}>
                {submitting ? 'Sending to kitchen...' : `Place order · ${money(total)}`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
