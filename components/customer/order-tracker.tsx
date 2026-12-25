'use client'

import { useCallback, useEffect, useState } from 'react'
import Script from 'next/script'
import { toast } from 'sonner'
import { CheckCircle2, CreditCard, RefreshCw, ShieldCheck, Ticket } from 'lucide-react'
import { Logo } from '@/components/logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaymentBadge, StatusBadge } from '@/components/staff/status-badge'
import { createPublicClient } from '@/lib/supabase/public'
import { VoucherCodeSchema } from '@/lib/validation'
import { dateTime, errorMessage, money } from '@/lib/format'
import type { OrderStatus, PaymentState } from '@/lib/types'

export type CustomerOrderPayload = {
  order: {
    id: string
    order_code: string
    status: OrderStatus
    payment_status: PaymentState
    subtotal: number
    discount: number
    voucher_discount?: number
    voucher_code?: string | null
    gst_rate: number
    tax: number
    total: number
    customer_name: string | null
    notes: string | null
    created_at: string
    collected_at: string | null
    handover_pin?: string | null
    pin_verified?: boolean
  }
  table: { label: string } | null
  restaurant: { name: string; gstin: string | null; address: string | null; phone: string | null } | null
  items: { name: string; quantity: number; unit_price: number; line_total: number; instructions: string | null }[]
  payment: {
    method: string
    amount: number
    amount_tendered?: number | null
    change_given?: number | null
    verified_at: string | null
    reference: string | null
  } | null
}

const KITCHEN_STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'new', label: 'Order Placed' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'dispatched', label: 'Dispatched' },
]

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void }
  }
}

export function OrderTracker({
  code,
  initialToken,
  initialOrder,
  onlinePayEnabled,
}: {
  code: string
  initialToken: string | null
  initialOrder: CustomerOrderPayload | null
  onlinePayEnabled: boolean
}) {
  const [token, setToken] = useState<string | null>(initialToken)
  const [checkingToken, setCheckingToken] = useState(!initialToken)
  const [orderData, setOrderData] = useState<CustomerOrderPayload | null>(initialOrder)
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)
  const [voucherCode, setVoucherCode] = useState('')
  const [applyingVoucher, setApplyingVoucher] = useState(false)

  useEffect(() => {
    if (!token) {
      try {
        const stored = sessionStorage.getItem(`rf-order-${code}`)
        if (stored) {
          setLoading(true)
          setToken(stored)
        }
      } catch {
        // Ignore
      }
      setCheckingToken(false)
    } else {
      setCheckingToken(false)
    }
  }, [code, token])

  const fetchOrder = useCallback(async () => {
    if (!token) return
    const { data, error } = await createPublicClient().rpc('get_customer_order', { p_code: code, p_token: token })
    if (error) setFetchError('Could not refresh order status. Retrying automatically.')
    else {
      setFetchError(null)
      if (data) setOrderData(data as CustomerOrderPayload)
    }
    setLoading(false)
  }, [code, token])

  async function applyVoucher(e: React.FormEvent) {
    e.preventDefault()
    if (!token) return
    const parsed = VoucherCodeSchema.safeParse(voucherCode)
    if (!parsed.success) return toast.error(parsed.error.issues[0].message)
    setApplyingVoucher(true)
    const { error } = await createPublicClient().rpc('apply_voucher_to_order', {
      p_order_code: code,
      p_customer_token: token,
      p_voucher_code: parsed.data,
    })
    setApplyingVoucher(false)
    if (error) return toast.error(errorMessage(error))
    toast.success(`Voucher ${parsed.data} applied`)
    setVoucherCode('')
    fetchOrder()
  }

  const canPoll = Boolean(initialOrder) || (Boolean(token) && token !== initialToken)

  useEffect(() => {
    if (!token || !canPoll) return
    fetchOrder()
    const id = setInterval(fetchOrder, 3000)
    return () => clearInterval(id)
  }, [token, canPoll, fetchOrder])

  async function startOnlinePayment() {
    if (!token || !orderData) return
    setPaying(true)
    try {
      const res = await fetch('/api/payments/razorpay/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_code: code, customer_token: token }),
      })
      const payload = await res.json()
      if (!res.ok) {
        toast.error(payload.error ?? 'Could not initiate online payment')
        setPaying(false)
        return
      }
      if (!window.Razorpay) {
        toast.error('Payment checkout failed to load. Please refresh and try again.')
        setPaying(false)
        return
      }
      const rzp = new window.Razorpay({
        key: payload.keyId,
        amount: payload.amountPaise,
        currency: payload.currency,
        name: payload.restaurantName,
        description: `Order ${code}`,
        order_id: payload.providerOrderId,
        handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          const verifyRes = await fetch('/api/payments/razorpay/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order_code: code, customer_token: token, ...response }),
          })
          const verifyBody = await verifyRes.json()
          if (!verifyRes.ok) toast.error(verifyBody.error ?? 'Payment verification failed')
          else toast.success('Payment verified!')
          setPaying(false)
          fetchOrder()
        },
        modal: {
          ondismiss: () => setPaying(false),
        },
      })
      rzp.open()
    } catch {
      toast.error('Payment initialization failed')
      setPaying(false)
    }
  }

  return (
    <div className="min-h-screen bg-muted">
      {onlinePayEnabled && <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />}
      <header className="border-b bg-secondary text-secondary-foreground">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
          <Logo className="text-base" />
          <Badge variant="outline" className="border-sidebar-border font-mono text-secondary-foreground">
            {code}
          </Badge>
        </div>
      </header>

      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        {(loading || checkingToken) && (
          <Card className="p-8 text-center text-sm text-muted-foreground">Loading your order...</Card>
        )}

        {fetchError && (
          <Card className="border-destructive/40 bg-destructive/5 px-4 py-2 text-xs text-destructive">{fetchError}</Card>
        )}

        {!loading && !checkingToken && !orderData && (
          <Card className="p-8 text-center">
            <CardTitle>Order not accessible</CardTitle>
            <p className="mt-2 text-sm text-muted-foreground">
              Open this page from the confirmation link on the device where you placed your order.
            </p>
          </Card>
        )}

        {orderData && (
          <>
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">{orderData.restaurant?.name}</p>
                  <CardTitle className="font-mono text-xl font-bold">{orderData.order.order_code}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Table {orderData.table?.label ?? '-'} &middot; {dateTime(orderData.order.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={orderData.order.status} />
                  <PaymentBadge status={orderData.order.payment_status} />
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {orderData.order.status === 'cancelled' ? (
                  <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    This order was cancelled. Please contact restaurant staff for assistance.
                  </p>
                ) : (
                  <ol className="grid gap-2 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
                    {KITCHEN_STEPS.map((s, idx) => {
                      const activeIdx =
                        orderData.order.status === 'completed'
                          ? KITCHEN_STEPS.length
                          : KITCHEN_STEPS.findIndex((x) => x.key === orderData.order.status)
                      const done = activeIdx >= idx
                      return (
                        <li
                          key={s.key}
                          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                            done ? 'border-primary bg-accent text-accent-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          <CheckCircle2 className={`size-3.5 shrink-0 ${done ? 'text-primary' : 'opacity-30'}`} />
                          {s.label}
                        </li>
                      )
                    })}
                    <li
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                        orderData.order.payment_status === 'paid'
                          ? 'border-success bg-success/10 text-success'
                          : 'border-primary/40 bg-accent/40 text-accent-foreground'
                      }`}
                    >
                      <CheckCircle2
                        className={`size-3.5 shrink-0 ${orderData.order.payment_status === 'paid' ? 'text-success' : 'opacity-40'}`}
                      />
                      {orderData.order.payment_status === 'paid' ? 'Paid' : 'Payment Pending'}
                    </li>
                    <li
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                        orderData.order.status === 'completed' && orderData.order.payment_status === 'paid'
                          ? 'border-success bg-success/10 text-success'
                          : 'text-muted-foreground'
                      }`}
                    >
                      <CheckCircle2
                        className={`size-3.5 shrink-0 ${
                          orderData.order.status === 'completed' && orderData.order.payment_status === 'paid'
                            ? 'text-success'
                            : 'opacity-30'
                        }`}
                      />
                      Paid / Completed
                    </li>
                  </ol>
                )}
                {orderData.order.handover_pin && !['completed', 'cancelled'].includes(orderData.order.status) && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/40 bg-accent/60 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs">
                      <ShieldCheck className="size-4 shrink-0 text-primary" />
                      <div>
                        <p className="font-semibold text-accent-foreground">Delivery handover PIN</p>
                        <p className="text-muted-foreground">Share this PIN with the waiter when your dish arrives.</p>
                      </div>
                    </div>
                    <span className="font-mono text-xl font-bold tracking-widest text-primary">
                      {orderData.order.handover_pin}
                    </span>
                  </div>
                )}

                <div className="flex justify-end">
                  <Button variant="ghost" size="sm" onClick={fetchOrder}>
                    <RefreshCw className="size-3.5" /> Refresh status
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Bill summary</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-0">Item</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="px-0 text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orderData.items.map((item, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="px-0 whitespace-normal">
                          {item.name}
                          {item.instructions && <p className="text-xs italic text-muted-foreground">{item.instructions}</p>}
                        </TableCell>
                        <TableCell className="text-right">{item.quantity}</TableCell>
                        <TableCell className="px-0 text-right">{money(item.line_total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <dl className="flex flex-col gap-1 text-sm">
                  <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(orderData.order.subtotal)}</dd></div>
                  {Number(orderData.order.discount) > 0 && (
                    <div className="flex justify-between"><dt>Discount</dt><dd>-{money(orderData.order.discount)}</dd></div>
                  )}
                  {Number(orderData.order.voucher_discount ?? 0) > 0 && (
                    <div className="flex justify-between text-success">
                      <dt>Voucher{orderData.order.voucher_code ? ` (${orderData.order.voucher_code})` : ''}</dt>
                      <dd>-{money(orderData.order.voucher_discount)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between text-muted-foreground">
                    <dt>GST ({orderData.order.gst_rate}%)</dt>
                    <dd>{money(orderData.order.tax)}</dd>
                  </div>
                  <div className="flex justify-between border-t pt-2 text-base font-bold">
                    <dt>Total</dt>
                    <dd>{money(orderData.order.total)}</dd>
                  </div>
                </dl>

                {orderData.order.payment_status === 'unpaid' &&
                  orderData.order.status !== 'cancelled' &&
                  !orderData.order.voucher_code && (
                    <form onSubmit={applyVoucher} className="flex items-end gap-2 rounded-lg border p-3">
                      <div className="flex flex-1 flex-col gap-1.5">
                        <Label htmlFor="cust-voucher" className="flex items-center gap-1 text-xs">
                          <Ticket className="size-3.5 text-primary" /> Have a loyalty voucher?
                        </Label>
                        <Input
                          id="cust-voucher"
                          value={voucherCode}
                          onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                          placeholder="RFV..."
                          className="font-mono uppercase"
                          maxLength={32}
                        />
                      </div>
                      <Button type="submit" variant="outline" size="sm" disabled={applyingVoucher || !voucherCode.trim()}>
                        {applyingVoucher ? 'Applying...' : 'Apply'}
                      </Button>
                    </form>
                  )}

                {orderData.order.payment_status === 'paid' && orderData.payment && (
                  <p className="rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
                    Paid {money(orderData.payment.amount)} via {orderData.payment.method === 'upi' ? 'GPay' : orderData.payment.method.toUpperCase()}
                    {orderData.payment.reference ? ` (${orderData.payment.reference})` : ''}
                    {Number(orderData.payment.change_given ?? 0) > 0
                      ? ` · Tendered ${money(orderData.payment.amount_tendered)}, Change ${money(orderData.payment.change_given)}`
                      : ''}.
                  </p>
                )}

                {orderData.order.payment_status === 'unpaid' && orderData.order.status !== 'cancelled' && (
                  <div className="flex flex-col gap-2">
                    {onlinePayEnabled ? (
                      <Button size="lg" onClick={startOnlinePayment} disabled={paying}>
                        <CreditCard className="size-4" />
                        {paying ? 'Opening checkout...' : `Pay ${money(orderData.order.total)} online`}
                      </Button>
                    ) : (
                      <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                        Show Order ID <span className="font-mono font-bold text-foreground">{orderData.order.order_code}</span> at the
                        cashier counter to pay by Cash or GPay.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  )
}
