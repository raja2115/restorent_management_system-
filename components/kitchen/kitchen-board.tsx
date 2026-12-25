'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { StatusBadge } from '@/components/staff/status-badge'
import { useKitchenOrders } from '@/lib/hooks'
import { createClient } from '@/lib/supabase/client'
import { errorMessage, timeAgo } from '@/lib/format'
import type { KitchenOrder, OrderStatus } from '@/lib/types'

const COLUMNS: { status: OrderStatus; title: string; next?: { status: OrderStatus; label: string } }[] = [
  { status: 'new', title: 'New', next: { status: 'accepted', label: 'Accept' } },
  { status: 'accepted', title: 'Accepted', next: { status: 'preparing', label: 'Preparing' } },
  { status: 'preparing', title: 'Preparing', next: { status: 'ready', label: 'Ready' } },
  { status: 'ready', title: 'Ready', next: { status: 'dispatched', label: 'Dispatched' } },
  { status: 'dispatched', title: 'Dispatched' },
]

export function KitchenBoard() {
  const { data = [], isLoading, error, mutate } = useKitchenOrders()
  const [busy, setBusy] = useState<string | null>(null)
  const [tab, setTab] = useState<'all' | OrderStatus>('all')

  async function advance(order: KitchenOrder, status: OrderStatus) {
    setBusy(order.id)
    const { error } = await createClient().rpc('kitchen_set_status', { p_order: order.id, p_status: status })
    setBusy(null)
    if (error) {
      const msg = errorMessage(error)
      if (status === 'dispatched' && msg.toLowerCase().includes('dispatched')) {
        toast.error('Apply migration 005_kitchen_dispatched.sql in Supabase SQL Editor to enable Dispatched status.')
      } else {
        toast.error(msg)
      }
      return
    }
    toast.success(`Order ${order.order_code} marked ${status}`)
    mutate()
  }

  if (error) {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <p className="text-sm text-destructive">Could not load orders: {errorMessage(error)}</p>
        <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
      </Card>
    )
  }

  const visibleCols = tab === 'all' ? COLUMNS : COLUMNS.filter((c) => c.status === tab)

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as 'all' | OrderStatus)} className="gap-4">
      <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
        <TabsTrigger value="all">
          All active <Badge variant="secondary">{data.length}</Badge>
        </TabsTrigger>
        {COLUMNS.map((col) => (
          <TabsTrigger key={col.status} value={col.status}>
            {col.title} <Badge variant="outline">{data.filter((o) => o.status === col.status).length}</Badge>
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value={tab} className="outline-none">
        <div className={tab === 'all' ? 'grid gap-4 md:grid-cols-2 xl:grid-cols-5' : 'grid gap-4 md:grid-cols-2 xl:grid-cols-3'}>
          {visibleCols.map((col) => {
            const orders = data.filter((o) => o.status === col.status)
            return (
              <section key={col.status} aria-label={col.title} className="flex flex-col gap-3 rounded-xl bg-background p-3">
                <h2 className="flex items-center justify-between px-1 font-semibold">
                  {col.title}
                  <Badge variant="secondary">{orders.length}</Badge>
                </h2>
                {isLoading && <p className="px-1 text-sm text-muted-foreground">Loading...</p>}
                {!isLoading && orders.length === 0 && <p className="px-1 text-sm text-muted-foreground">No orders</p>}
                {orders.map((o) => (
                  <Card key={o.id} size="sm">
                    <CardHeader className="flex flex-row items-start justify-between gap-2 pb-0">
                      <div>
                        <p className="font-mono text-xs font-semibold text-muted-foreground">{o.order_code}</p>
                        <CardTitle className="text-base font-bold">Table {o.dining_tables?.label ?? '-'}</CardTitle>
                        {o.customer_name && <p className="text-xs text-muted-foreground">{o.customer_name}</p>}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <StatusBadge status={o.status} />
                        <span className="text-xs text-muted-foreground">{timeAgo(o.created_at)}</span>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      <ul className="flex flex-col gap-1.5">
                        {o.order_items.map((i) => (
                          <li key={i.id} className="text-sm">
                            <span className="font-bold text-primary">{i.quantity}x</span> {i.name}
                            {i.instructions && <p className="text-xs italic text-muted-foreground">{i.instructions}</p>}
                          </li>
                        ))}
                      </ul>
                      {o.notes && <p className="rounded-md bg-accent px-2 py-1 text-xs text-accent-foreground">Note: {o.notes}</p>}
                    </CardContent>
                    {col.next && (
                      <CardFooter>
                        <Button className="w-full" onClick={() => advance(o, col.next!.status)} disabled={busy === o.id}>
                          {busy === o.id ? 'Updating...' : col.next.label}
                        </Button>
                      </CardFooter>
                    )}
                  </Card>
                ))}
              </section>
            )
          })}
        </div>
      </TabsContent>
    </Tabs>
  )
}
