'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Printer, RefreshCw, Ticket } from 'lucide-react'
import useSWR from 'swr'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaymentBadge, StatusBadge } from '@/components/staff/status-badge'
import { createClient } from '@/lib/supabase/client'
import { reconcileOnlinePayment } from '@/app/cashier/actions'
import { dateTime, errorMessage, money } from '@/lib/format'
import { VoucherCodeSchema } from '@/lib/validation'
import type { Order, Payment } from '@/lib/types'
import { cn } from '@/lib/utils'

const METHODS = [
  { id: 'cash', label: 'Cash' },
  { id: 'upi', label: 'GPay' },
] as const

export function BillPanel({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const [method, setMethod] = useState<(typeof METHODS)[number]['id']>('cash')
  const [reference, setReference] = useState('')
  const [discount, setDiscount] = useState(String(order.discount))
  const [voucherCode, setVoucherCode] = useState('')
  const [tendered, setTendered] = useState(String(order.total))
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const settled = order.payment_status === 'paid' || order.status === 'cancelled'
  const cgst = Number(order.tax) / 2
  const billTotal = Number(order.total)
  const tenderedNum = Number(tendered)
  const cashShort = method === 'cash' && (!Number.isFinite(tenderedNum) || tenderedNum < billTotal)
  const changeDue = method === 'cash' && Number.isFinite(tenderedNum) && tenderedNum > billTotal ? tenderedNum - billTotal : 0
  const supabase = createClient()

  useEffect(() => {
    setDiscount(String(order.discount))
    setTendered(String(order.total))
    setReference('')
    setVoucherCode('')
    setBlocked(false)
  }, [order.id, order.discount, order.total])

  const { data: payments = [], mutate: mutatePayments } = useSWR<Payment[]>(['order-payments', order.id], async () => {
    const res = await supabase
      .from('payments')
      .select('id, restaurant_id, order_id, method, amount, amount_tendered, change_given, status, reference, provider_order_id, provider_payment_id, verified_by, verified_at, created_at')
      .eq('order_id', order.id)
      .order('created_at', { ascending: false })
    if (!res.error) return (res.data ?? []) as Payment[]
    if (res.error.message?.includes('amount_tendered')) {
      const fb = await supabase
        .from('payments')
        .select('id, restaurant_id, order_id, method, amount, status, reference, provider_order_id, provider_payment_id, verified_by, verified_at, created_at')
        .eq('order_id', order.id)
        .order('created_at', { ascending: false })
      if (fb.error) throw fb.error
      return (fb.data ?? []) as Payment[]
    }
    throw res.error
  })

  const verifiedPayment = payments.find((p) => p.status === 'verified')
  const pendingOnline = payments.find((p) => p.status === 'pending')

  async function run(fn: () => PromiseLike<{ data?: unknown; error: unknown }>, success: string) {
    setBusy(true)
    const { data, error } = await fn()
    setBusy(false)
    if (error) {
      const msg = errorMessage(error)
      if (msg.includes('online payment is in progress')) setBlocked(true)
      toast.error(msg)
      return
    }
    const result = data as { ok?: boolean; error?: string } | null
    if (result && typeof result === 'object' && result.ok === false) {
      toast.error(result.error ?? 'Action could not be completed')
      return
    }
    toast.success(success)
    setReference('')
    setVoucherCode('')
    mutatePayments()
    onChanged()
  }

  async function reconcile() {
    setBusy(true)
    const res = await reconcileOnlinePayment(order.id)
    setBusy(false)
    if (res.error) return toast.error(res.error)
    toast.success(res.message ?? 'Updated')
    setBlocked(false)
    mutatePayments()
    onChanged()
  }

  async function applyVoucher(e: React.FormEvent) {
    e.preventDefault()
    const parsed = VoucherCodeSchema.safeParse(voucherCode)
    if (!parsed.success) return toast.error(parsed.error.issues[0].message)
    await run(
      () => supabase.rpc('cashier_apply_voucher', { p_order: order.id, p_voucher_code: parsed.data }),
      `Voucher ${parsed.data} applied`,
    )
  }

  async function verifyPayment() {
    if (method === 'cash' && cashShort) {
      return toast.error(`Cash tendered must be at least ${money(billTotal)}`)
    }
    await run(
      async () => {
        const res = await supabase.rpc('cashier_record_payment', {
          p_order: order.id,
          p_method: method,
          p_amount: billTotal,
          p_reference: method === 'upi' ? reference.trim() : null,
          ...(method === 'cash' ? { p_amount_tendered: tenderedNum } : {}),
        })
        if (res.error?.message?.includes('p_amount_tendered')) {
          return supabase.rpc('cashier_record_payment', {
            p_order: order.id,
            p_method: method,
            p_amount: billTotal,
            p_reference: method === 'upi' ? reference.trim() : null,
          })
        }
        return res
      },
      method === 'cash' && changeDue > 0 ? `Payment verified. Return ${money(changeDue)} change.` : 'Payment verified',
    )
  }

  return (
    <Card aria-label="Bill" className="gap-5 p-5">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 p-0">
        <div>
          <CardTitle className="font-mono text-xl font-bold">{order.order_code}</CardTitle>
          <p className="text-sm text-muted-foreground">
            Table {order.dining_tables?.label ?? '-'} &middot; {dateTime(order.created_at)}
            {order.customer_name ? ` · ${order.customer_name}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={order.status} />
          <PaymentBadge status={order.payment_status} />
          <Button variant="outline" size="sm" onClick={() => window.print()} className="no-print">
            <Printer className="size-4" /> Print
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-5 p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-0">Item</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="px-0 text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.order_items.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="px-0 whitespace-normal">{i.name}</TableCell>
                <TableCell className="text-right">{i.quantity}</TableCell>
                <TableCell className="text-right">{money(i.unit_price)}</TableCell>
                <TableCell className="px-0 text-right">{money(i.line_total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <dl className="flex flex-col gap-1.5 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
          {Number(order.discount) > 0 && (
            <div className="flex justify-between"><dt>Discount</dt><dd>-{money(order.discount)}</dd></div>
          )}
          {Number(order.voucher_discount ?? 0) > 0 && (
            <div className="flex justify-between text-success"><dt>Loyalty voucher</dt><dd>-{money(order.voucher_discount)}</dd></div>
          )}
          <div className="flex justify-between text-muted-foreground"><dt>CGST ({Number(order.gst_rate) / 2}%)</dt><dd>{money(cgst)}</dd></div>
          <div className="flex justify-between text-muted-foreground"><dt>SGST ({Number(order.gst_rate) / 2}%)</dt><dd>{money(cgst)}</dd></div>
          <div className="flex justify-between border-t pt-2 text-lg font-bold"><dt>Total</dt><dd>{money(order.total)}</dd></div>
        </dl>

        {verifiedPayment && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="uppercase">{verifiedPayment.method === 'upi' ? 'GPay' : verifiedPayment.method}</Badge>
              <span>Verified {money(verifiedPayment.amount)}</span>
              {Number(verifiedPayment.change_given ?? 0) > 0 && (
                <span className="text-muted-foreground">
                  Tendered {money(verifiedPayment.amount_tendered)} · Change {money(verifiedPayment.change_given)}
                </span>
              )}
              {(verifiedPayment.reference || verifiedPayment.provider_payment_id) && (
                <span className="font-mono text-muted-foreground">
                  Ref: {verifiedPayment.reference ?? verifiedPayment.provider_payment_id}
                </span>
              )}
            </div>
            <span className="text-muted-foreground">{dateTime(verifiedPayment.verified_at)}</span>
          </div>
        )}

        {!settled && (
          <div className="no-print flex flex-col gap-4 rounded-lg border p-4">
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                run(() => supabase.rpc('cashier_apply_discount', { p_order: order.id, p_discount: Number(discount) }), 'Discount applied')
              }}
            >
              <div className="flex flex-1 flex-col gap-2">
                <Label htmlFor="discount">Discount (INR)</Label>
                <Input id="discount" type="number" min={0} max={order.subtotal} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </div>
              <Button type="submit" variant="outline" disabled={busy}>Apply</Button>
            </form>

            <form className="flex items-end gap-2" onSubmit={applyVoucher}>
              <div className="flex flex-1 flex-col gap-2">
                <Label htmlFor="cashier-voucher" className="flex items-center gap-1">
                  <Ticket className="size-3.5 text-primary" /> Single-use voucher
                </Label>
                <Input
                  id="cashier-voucher"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                  placeholder="RFV..."
                  className="font-mono uppercase"
                />
              </div>
              <Button type="submit" variant="outline" disabled={busy || !voucherCode.trim()}>Redeem</Button>
            </form>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Payment method</legend>
              <div className="grid grid-cols-2 gap-2">
                {METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={method === m.id}
                    onClick={() => setMethod(m.id)}
                    className={cn('rounded-lg border py-2 text-sm font-medium', method === m.id && 'border-primary bg-accent text-accent-foreground')}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </fieldset>

            {method === 'cash' ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="cash-tendered">Cash received (INR)</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="cash-tendered"
                    type="number"
                    min={0}
                    step="0.01"
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                  />
                  {[100, 200, 500, 2000].map((note) => (
                    <Button key={note} type="button" variant="outline" size="xs" onClick={() => setTendered(String(Math.max(note, Math.ceil(billTotal / note) * note)))}>
                      {note}
                    </Button>
                  ))}
                </div>
                <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
                  <span className="text-muted-foreground">{cashShort ? 'Remaining due' : 'Change to return'}</span>
                  <span className={cn('font-bold', cashShort ? 'text-destructive' : 'text-success')}>
                    {cashShort ? money(billTotal - (Number.isFinite(tenderedNum) ? tenderedNum : 0)) : money(changeDue)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Label htmlFor="ref">GPay transaction reference</Label>
                <Input id="ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="GPay / UPI transaction ID" required />
              </div>
            )}

            <Button
              size="lg"
              disabled={busy || (method === 'upi' && !reference.trim()) || cashShort}
              onClick={verifyPayment}
            >
              Verify {money(order.total)} received
            </Button>
            {(blocked || pendingOnline) && (
              <Button variant="outline" onClick={reconcile} disabled={busy}>
                <RefreshCw className="size-4" /> Check online payment status
              </Button>
            )}
          </div>
        )}

        {(order.status === 'ready' || order.status === 'dispatched') && order.payment_status === 'paid' && (
          <Button
            size="lg"
            className="no-print bg-success text-success-foreground hover:bg-success/90"
            disabled={busy}
            onClick={() => run(() => supabase.rpc('confirm_collection', { p_order: order.id }), 'Collection confirmed. Order completed.')}
          >
            Confirm dish collected
          </Button>
        )}
        {order.payment_status === 'paid' && !['ready', 'dispatched', 'completed'].includes(order.status) && (
          <p className="no-print text-sm text-muted-foreground">Paid. Collection can be confirmed once the kitchen marks it ready.</p>
        )}
      </CardContent>
    </Card>
  )
}
