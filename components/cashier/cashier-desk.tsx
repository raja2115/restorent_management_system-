'use client'

import { useState } from 'react'
import { Search } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PaymentBadge, StatusBadge } from '@/components/staff/status-badge'
import { BillPanel } from '@/components/cashier/bill-panel'
import { useOrders } from '@/lib/hooks'
import { createClient } from '@/lib/supabase/client'
import { money } from '@/lib/format'
import { ORDER_SELECT, type Order } from '@/lib/types'
import { cn } from '@/lib/utils'

export function CashierDesk() {
  const { data = [], mutate } = useOrders(['new', 'accepted', 'preparing', 'ready', 'dispatched'])
  const { data: completed = [], mutate: mutateCompleted } = useOrders(['completed'], 30, false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [found, setFound] = useState<Order | null>(null)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'active' | 'completed'>('active')

  const queue = data.filter((o) => o.payment_status === 'unpaid' || o.status === 'ready' || o.status === 'dispatched')
  const selected =
    data.find((o) => o.id === selectedId) ??
    completed.find((o) => o.id === selectedId) ??
    (found?.id === selectedId ? found : null)

  async function search(e: React.FormEvent) {
    e.preventDefault()
    const code = query.trim().toUpperCase()
    if (!code) return
    const { data: order } = await createClient().from('orders').select(ORDER_SELECT).eq('order_code', code).maybeSingle()
    if (!order) return toast.error(`No order found for ${code}`)
    setFound(order as unknown as Order)
    setSelectedId((order as unknown as Order).id)
    setQuery('')
  }

  async function refresh() {
    await Promise.all([mutate(), mutateCompleted()])
    if (found) {
      const { data: order } = await createClient().from('orders').select(ORDER_SELECT).eq('id', found.id).maybeSingle()
      if (order) setFound(order as unknown as Order)
    }
  }

  function renderList(list: Order[], emptyText: string) {
    if (list.length === 0) return <p className="px-1 py-4 text-sm text-muted-foreground">{emptyText}</p>
    return list.map((o) => (
      <button
        key={o.id}
        type="button"
        onClick={() => setSelectedId(o.id)}
        className={cn(
          'flex items-center justify-between gap-3 rounded-lg border p-3 text-left hover:bg-muted',
          selectedId === o.id && 'border-primary ring-1 ring-primary',
        )}
      >
        <div className="flex flex-col gap-1">
          <span className="font-mono text-sm font-bold">{o.order_code}</span>
          <span className="text-xs text-muted-foreground">Table {o.dining_tables?.label ?? '-'}</span>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="font-semibold">{money(o.total)}</span>
          <div className="flex gap-1">
            <StatusBadge status={o.status} />
            <PaymentBadge status={o.payment_status} />
          </div>
        </div>
      </button>
    ))
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="no-print flex flex-col gap-4">
        <form onSubmit={search} className="flex gap-2" role="search">
          <label htmlFor="order-search" className="sr-only">
            Order ID
          </label>
          <Input
            id="order-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Scan or type Order ID, e.g. RF3A9C21"
            autoFocus
            className="bg-background font-mono uppercase"
          />
          <Button type="submit" aria-label="Search order">
            <Search className="size-4" />
          </Button>
        </form>

        <Card className="gap-3 p-3">
          <Tabs value={tab} onValueChange={(v) => setTab(v as 'active' | 'completed')}>
            <TabsList className="w-full">
              <TabsTrigger value="active">
                Active bills <Badge variant="secondary">{queue.length}</Badge>
              </TabsTrigger>
              <TabsTrigger value="completed">
                Completed <Badge variant="outline">{completed.length}</Badge>
              </TabsTrigger>
            </TabsList>
            <TabsContent value="active" className="mt-2 flex flex-col gap-2">
              {renderList(queue, 'No active bills')}
            </TabsContent>
            <TabsContent value="completed" className="mt-2 flex flex-col gap-2">
              {renderList(completed, 'No completed orders yet')}
            </TabsContent>
          </Tabs>
        </Card>
      </div>
      {selected ? (
        <BillPanel key={selected.id} order={selected} onChanged={refresh} />
      ) : (
        <div className="flex items-center justify-center rounded-xl border border-dashed bg-background p-10 text-sm text-muted-foreground">
          Select a bill or search an Order ID
        </div>
      )}
    </div>
  )
}
