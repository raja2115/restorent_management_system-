'use client'

import { useCallback, useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { CheckCircle2, Clock, KeyRound, Users, Utensils } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PaymentBadge, StatusBadge } from '@/components/staff/status-badge'
import { createClient } from '@/lib/supabase/client'
import { useOrders, useRealtime } from '@/lib/hooks'
import { errorMessage, money, timeAgo } from '@/lib/format'
import { HandoverPinSchema } from '@/lib/validation'
import type { DiningTable, Order } from '@/lib/types'
import { cn } from '@/lib/utils'

export function WaiterFloorPlan() {
  const supabase = createClient()
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pinOrder, setPinOrder] = useState<Order | null>(null)
  const [pinValue, setPinValue] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)

  const {
    data: tables = [],
    isLoading: tablesLoading,
    error: tablesError,
    mutate: mutateTables,
  } = useSWR<DiningTable[]>('waiter-tables', async () => {
    const { data, error } = await supabase
      .from('dining_tables')
      .select('id, restaurant_id, label, seats, qr_token, pos_x, pos_y, status, is_active, created_at')
      .eq('is_active', true)
      .order('pos_y', { ascending: true })
      .order('pos_x', { ascending: true })
      .order('label', { ascending: true })
    if (error) throw error
    return (data ?? []) as DiningTable[]
  })

  const {
    data: activeOrders = [],
    isLoading: ordersLoading,
    error: ordersError,
    mutate: mutateOrders,
  } = useOrders(['new', 'accepted', 'preparing', 'ready', 'dispatched'])

  const refreshAll = useCallback(() => {
    mutateOrders()
    mutateTables()
  }, [mutateOrders, mutateTables])

  useRealtime('orders', refreshAll)

  const loadError = tablesError ?? ordersError
  if (loadError) {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <p className="text-sm text-destructive">Could not load floor plan: {errorMessage(loadError)}</p>
        <Button variant="outline" size="sm" onClick={refreshAll}>
          Retry
        </Button>
      </Card>
    )
  }

  const readyOrders = activeOrders.filter((o) => o.status === 'ready' || o.status === 'dispatched')
  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? null
  const tableOrders = selectedTable ? activeOrders.filter((o) => o.table_id === selectedTable.id) : []

  function openPinPrompt(order: Order) {
    setPinOrder(order)
    setPinValue('')
    setPinError(null)
  }

  async function submitHandoverPin(e: React.FormEvent) {
    e.preventDefault()
    if (!pinOrder) return
    const parsed = HandoverPinSchema.safeParse(pinValue)
    if (!parsed.success) return setPinError(parsed.error.issues[0].message)
    setBusyId(pinOrder.id)
    setPinError(null)
    const { data, error } = await supabase.rpc('confirm_collection', { p_order: pinOrder.id, p_pin: parsed.data })
    setBusyId(null)
    if (error) {
      setPinError(errorMessage(error))
      return
    }
    const result = data as { ok?: boolean; error?: string } | null
    if (result && result.ok === false) {
      setPinError(result.error ?? 'Invalid handover PIN')
      return
    }
    toast.success(`Order ${pinOrder.order_code} served & completed`)
    setPinOrder(null)
    setPinValue('')
    refreshAll()
  }

  function renderServeAction(order: Order) {
    if ((order.status === 'ready' || order.status === 'dispatched') && order.payment_status === 'paid') {
      return (
        <Button
          size="sm"
          className="bg-success text-success-foreground hover:bg-success/90"
          disabled={busyId === order.id}
          onClick={() => openPinPrompt(order)}
        >
          <CheckCircle2 className="size-4" />
          {busyId === order.id ? 'Completing...' : 'Verify PIN & serve'}
        </Button>
      )
    }
    if ((order.status === 'ready' || order.status === 'dispatched') && order.payment_status === 'unpaid') {
      return (
        <Badge variant="outline" className="border-primary/40 text-accent-foreground">
          Awaiting cashier payment
        </Badge>
      )
    }
    return null
  }

  const occupiedCount = tables.filter((t) => t.status === 'occupied').length

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground">Tables occupied</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">
            {occupiedCount} / {tables.length}
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground">Ready to serve</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-success">{readyOrders.length}</CardContent>
        </Card>
        <Card size="sm">
          <CardHeader className="pb-0">
            <CardTitle className="text-sm text-muted-foreground">In kitchen</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">{activeOrders.length - readyOrders.length}</CardContent>
        </Card>
      </div>

      <Tabs defaultValue="floor" className="gap-4">
        <TabsList>
          <TabsTrigger value="floor">
            Floor plan <Badge variant="secondary">{tables.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="ready">
            Ready orders <Badge variant={readyOrders.length > 0 ? 'default' : 'outline'}>{readyOrders.length}</Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="floor">
          {tablesLoading ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">Loading tables...</Card>
          ) : tables.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">No active dining tables configured.</Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {tables.map((t) => {
                const orders = activeOrders.filter((o) => o.table_id === t.id)
                const hasReady = orders.some((o) => o.status === 'ready' || o.status === 'dispatched')
                const occupied = t.status === 'occupied' || orders.length > 0
                return (
                  <Card
                    key={t.id}
                    className={cn(
                      'cursor-pointer transition-shadow hover:shadow-md',
                      hasReady && 'ring-2 ring-success',
                      !hasReady && occupied && 'ring-1 ring-primary/50',
                    )}
                    onClick={() => setSelectedTableId(t.id)}
                  >
                    <CardHeader className="flex flex-row items-start justify-between gap-2 pb-0">
                      <div>
                        <CardTitle className="text-xl font-bold">{t.label}</CardTitle>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Users className="size-3.5" /> {t.seats} seats
                        </p>
                      </div>
                      <Badge variant={occupied ? 'default' : 'outline'}>
                        {occupied ? 'Occupied' : 'Available'}
                      </Badge>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      {orders.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No active orders</p>
                      ) : (
                        orders.map((o) => (
                          <div key={o.id} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-2.5 py-2 text-xs">
                            <span className="font-mono font-bold">{o.order_code}</span>
                            <div className="flex items-center gap-1">
                              <StatusBadge status={o.status} />
                              <PaymentBadge status={o.payment_status} />
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                    {hasReady && (
                      <CardFooter className="text-xs font-semibold text-success">
                        <Utensils className="mr-1.5 size-3.5" /> Dish ready to serve
                      </CardFooter>
                    )}
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="ready">
          {ordersLoading ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">Loading ready orders...</Card>
          ) : readyOrders.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">No dishes waiting to be served right now.</Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {readyOrders.map((o) => (
                <Card key={o.id}>
                  <CardHeader className="flex flex-row items-start justify-between gap-2 pb-0">
                    <div>
                      <p className="font-mono text-xs font-semibold text-muted-foreground">{o.order_code}</p>
                      <CardTitle className="text-lg font-bold">Table {o.dining_tables?.label ?? '-'}</CardTitle>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={o.status} />
                      <PaymentBadge status={o.payment_status} />
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <ul className="flex flex-col gap-1 text-sm">
                      {o.order_items.map((item) => (
                        <li key={item.id}>
                          <span className="font-bold text-primary">{item.quantity}x</span> {item.name}
                        </li>
                      ))}
                    </ul>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="size-3.5" /> {timeAgo(o.updated_at)} &middot; {money(o.total)}
                    </p>
                  </CardContent>
                  <CardFooter className="justify-between">{renderServeAction(o)}</CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(selectedTable)} onOpenChange={(open) => !open && setSelectedTableId(null)}>
        <DialogContent className="sm:max-w-lg">
          {selectedTable && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  Table {selectedTable.label}
                  <Badge variant={selectedTable.status === 'occupied' || tableOrders.length > 0 ? 'default' : 'outline'}>
                    {selectedTable.status === 'occupied' || tableOrders.length > 0 ? 'Occupied' : 'Available'}
                  </Badge>
                </DialogTitle>
                <DialogDescription>
                  {selectedTable.seats} seats &middot; {tableOrders.length} active order(s)
                </DialogDescription>
              </DialogHeader>
              <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
                {tableOrders.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">Table is currently free with no open orders.</p>
                ) : (
                  tableOrders.map((o) => (
                    <Card key={o.id} size="sm">
                      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-0">
                        <span className="font-mono font-bold">{o.order_code}</span>
                        <div className="flex items-center gap-1">
                          <StatusBadge status={o.status} />
                          <PaymentBadge status={o.payment_status} />
                        </div>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-2">
                        <ul className="text-sm">
                          {o.order_items.map((i) => (
                            <li key={i.id}>
                              <span className="font-semibold text-primary">{i.quantity}x</span> {i.name}
                            </li>
                          ))}
                        </ul>
                        <div className="flex items-center justify-between border-t pt-2 text-sm font-semibold">
                          <span>Bill total</span>
                          <span>{money(o.total)}</span>
                        </div>
                        {renderServeAction(o)}
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(pinOrder)} onOpenChange={(open) => !open && setPinOrder(null)}>
        <DialogContent className="sm:max-w-sm">
          {pinOrder && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <KeyRound className="size-4 text-primary" /> Verify handover PIN
                </DialogTitle>
                <DialogDescription>
                  Ask the guest at Table {pinOrder.dining_tables?.label ?? '-'} for the 4-digit PIN shown on order{' '}
                  <span className="font-mono font-semibold">{pinOrder.order_code}</span>.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={submitHandoverPin} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="handover-pin">4-digit PIN</Label>
                  <Input
                    id="handover-pin"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="0000"
                    value={pinValue}
                    onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))}
                    className="text-center font-mono text-xl tracking-widest"
                    autoFocus
                    required
                  />
                </div>
                {pinError && (
                  <p role="alert" className="text-xs text-destructive">
                    {pinError}
                  </p>
                )}
                <DialogFooter>
                  <Button type="submit" disabled={busyId === pinOrder.id || pinValue.length !== 4}>
                    {busyId === pinOrder.id ? 'Verifying...' : 'Confirm served'}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
