import Link from 'next/link'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/staff/page-header'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { money } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function AdminDashboardPage() {
  const staff = await requireRole(['super_admin'])
  const supabase = await createClient()
  const [{ data: orders = [] }, { data: tables = [] }, { data: inventory = [] }, { data: restaurant }] = await Promise.all([
    supabase
      .from('orders')
      .select('id, status, payment_status, total, created_at')
      .eq('restaurant_id', staff.restaurant_id)
      .order('created_at', { ascending: false })
      .limit(200),
    supabase.from('dining_tables').select('id, status, is_active').eq('restaurant_id', staff.restaurant_id).eq('is_active', true),
    supabase.from('inventory_items').select('id, name, unit, quantity, low_stock_threshold').eq('restaurant_id', staff.restaurant_id),
    supabase.from('restaurants').select('name, gst_rate, gstin').eq('id', staff.restaurant_id).maybeSingle(),
  ])

  const activeOrders = (orders ?? []).filter((o) => !['completed', 'cancelled'].includes(o.status))
  const paidRevenue = (orders ?? [])
    .filter((o) => o.payment_status === 'paid' && o.status !== 'cancelled')
    .reduce((sum, o) => sum + Number(o.total), 0)
  const occupiedTables = (tables ?? []).filter((t) => t.status === 'occupied').length
  const lowStock = (inventory ?? []).filter((i) => Number(i.quantity) <= Number(i.low_stock_threshold))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={restaurant?.name ?? 'Dashboard'} description="Live restaurant operations overview.">
        <Link href="/admin/tables">
          <Button variant="outline">Manage Tables &amp; QR</Button>
        </Link>
        <Link href="/kitchen">
          <Button>Kitchen display</Button>
        </Link>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Active orders</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold">{activeOrders.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Verified revenue</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold text-success">{money(paidRevenue)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Occupied tables</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold">{occupiedTables} / {(tables ?? []).length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Low stock alerts</CardTitle></CardHeader>
          <CardContent className="text-3xl font-bold text-primary">{lowStock.length}</CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Quick operations</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/kitchen"><Button variant="outline">Kitchen board</Button></Link>
            <Link href="/waiter"><Button variant="outline">Waiter floor plan</Button></Link>
            <Link href="/cashier"><Button variant="outline">Cashier billing</Button></Link>
            <Link href="/admin/menu"><Button variant="outline">Edit menu</Button></Link>
            <Link href="/admin/staff"><Button variant="outline">Staff accounts</Button></Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Low stock items</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2">
            {lowStock.length === 0 ? (
              <p className="text-sm text-muted-foreground">All inventory levels are healthy.</p>
            ) : (
              lowStock.map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                  <span>{item.name}</span>
                  <Badge variant="destructive">{item.quantity} {item.unit}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
