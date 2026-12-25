'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Eye } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PaymentBadge, StatusBadge } from '@/components/staff/status-badge'
import { createClient } from '@/lib/supabase/client'
import { useRealtime } from '@/lib/hooks'
import { dateTime, errorMessage, money } from '@/lib/format'
import { ORDER_SELECT, type Order, type OrderStatus } from '@/lib/types'

export default function AdminOrdersPage() {
  const supabase = createClient()
  const [filter, setFilter] = useState<'all' | OrderStatus>('all')
  const [selected, setSelected] = useState<Order | null>(null)
  const { data: orders = [], isLoading, error, mutate } = useSWR<Order[]>('admin-orders', async () => {
    const { data, error } = await supabase.from('orders').select(ORDER_SELECT).order('created_at', { ascending: false }).limit(150)
    if (error) throw error
    return (data ?? []) as unknown as Order[]
  })
  useRealtime('orders', mutate as () => void)

  async function cancelOrder(id: string) {
    const { error } = await supabase.rpc('admin_cancel_order', { p_order: id })
    if (error) return toast.error(errorMessage(error))
    toast.success('Order cancelled')
    setSelected(null)
    mutate()
  }

  const visible = filter === 'all' ? orders : orders.filter((o) => o.status === filter)

  return (
    <>
      <PageHeader title="Orders" description="All customer orders across tables." />
      <Tabs value={filter} onValueChange={(v) => setFilter(v as 'all' | OrderStatus)} className="mb-4">
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="all">All <Badge variant="secondary">{orders.length}</Badge></TabsTrigger>
          <TabsTrigger value="new">New</TabsTrigger>
          <TabsTrigger value="accepted">Accepted</TabsTrigger>
          <TabsTrigger value="preparing">Preparing</TabsTrigger>
          <TabsTrigger value="ready">Ready</TabsTrigger>
          <TabsTrigger value="dispatched">Dispatched</TabsTrigger>
          <TabsTrigger value="completed">Completed</TabsTrigger>
          <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
        </TabsList>
      </Tabs>
      {error ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-destructive">Failed to load orders: {errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
        </Card>
      ) : (
        <Card className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order ID</TableHead>
                <TableHead>Table</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
              ) : visible.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No orders found</TableCell></TableRow>
              ) : (
                visible.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="font-mono font-bold">{o.order_code}</TableCell>
                    <TableCell>{o.dining_tables?.label ?? '-'}</TableCell>
                    <TableCell><StatusBadge status={o.status} /></TableCell>
                    <TableCell><PaymentBadge status={o.payment_status} /></TableCell>
                    <TableCell className="text-right font-semibold">{money(o.total)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{dateTime(o.created_at)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon-xs" onClick={() => setSelected(o)} aria-label={`Inspect ${o.order_code}`}>
                          <Eye className="size-3.5" />
                        </Button>
                        {o.payment_status !== 'paid' && !['completed', 'cancelled'].includes(o.status) && (
                          <Button variant="destructive" size="xs" onClick={() => cancelOrder(o.id)}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="sm:max-w-lg">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 font-mono">
                  {selected.order_code}
                  <StatusBadge status={selected.status} />
                  <PaymentBadge status={selected.payment_status} />
                </DialogTitle>
                <DialogDescription>
                  Table {selected.dining_tables?.label ?? '-'} &middot; {dateTime(selected.created_at)}
                  {selected.customer_name ? ` · ${selected.customer_name}` : ''}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-3">
                <ul className="flex flex-col gap-1.5 text-sm">
                  {selected.order_items.map((item) => (
                    <li key={item.id} className="flex justify-between gap-2 border-b pb-1.5 last:border-0">
                      <span>
                        <span className="font-semibold text-primary">{item.quantity}x</span> {item.name}
                        {item.instructions && <span className="block text-xs italic text-muted-foreground">{item.instructions}</span>}
                      </span>
                      <span className="font-medium">{money(item.line_total)}</span>
                    </li>
                  ))}
                </ul>
                {selected.notes && (
                  <p className="rounded-md bg-accent px-2.5 py-1.5 text-xs text-accent-foreground">Note: {selected.notes}</p>
                )}
                <dl className="flex flex-col gap-1 border-t pt-2 text-sm">
                  <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(selected.subtotal)}</dd></div>
                  {Number(selected.discount) > 0 && (
                    <div className="flex justify-between"><dt>Discount</dt><dd>-{money(selected.discount)}</dd></div>
                  )}
                  <div className="flex justify-between text-muted-foreground"><dt>GST ({selected.gst_rate}%)</dt><dd>{money(selected.tax)}</dd></div>
                  <div className="flex justify-between font-bold"><dt>Total</dt><dd>{money(selected.total)}</dd></div>
                </dl>
                {selected.payment_status !== 'paid' && !['completed', 'cancelled'].includes(selected.status) && (
                  <Button variant="destructive" onClick={() => cancelOrder(selected.id)}>
                    Cancel order
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
