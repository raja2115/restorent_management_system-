import Link from 'next/link'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/staff/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { money } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>
}) {
  const staff = await requireRole(['super_admin'])
  const { from, to } = await searchParams
  const supabase = await createClient()

  let ordersQ = supabase
    .from('orders')
    .select('total, tax, discount, status, payment_status, created_at')
    .eq('restaurant_id', staff.restaurant_id)
  let paymentsQ = supabase
    .from('payments')
    .select('method, amount, status, created_at')
    .eq('restaurant_id', staff.restaurant_id)
    .eq('status', 'verified')
  let expensesQ = supabase.from('expenses').select('amount, spent_on').eq('restaurant_id', staff.restaurant_id)
  let purchasesQ = supabase.from('purchases').select('total_cost, purchased_on').eq('restaurant_id', staff.restaurant_id)

  if (from) {
    ordersQ = ordersQ.gte('created_at', `${from}T00:00:00`)
    paymentsQ = paymentsQ.gte('created_at', `${from}T00:00:00`)
    expensesQ = expensesQ.gte('spent_on', from)
    purchasesQ = purchasesQ.gte('purchased_on', from)
  }
  if (to) {
    ordersQ = ordersQ.lte('created_at', `${to}T23:59:59.999`)
    paymentsQ = paymentsQ.lte('created_at', `${to}T23:59:59.999`)
    expensesQ = expensesQ.lte('spent_on', to)
    purchasesQ = purchasesQ.lte('purchased_on', to)
  }

  const [{ data: orders = [] }, { data: payments = [] }, { data: expenses = [] }, { data: purchases = [] }] = await Promise.all([
    ordersQ,
    paymentsQ,
    expensesQ,
    purchasesQ,
  ])

  const paid = (orders ?? []).filter((o) => o.payment_status === 'paid' && o.status !== 'cancelled')
  const revenue = paid.reduce((s, o) => s + Number(o.total), 0)
  const gst = paid.reduce((s, o) => s + Number(o.tax), 0)
  const expenseTotal = (expenses ?? []).reduce((s, e) => s + Number(e.amount), 0)
  const purchaseTotal = (purchases ?? []).reduce((s, p) => s + Number(p.total_cost), 0)
  const net = revenue - expenseTotal - purchaseTotal

  const byMethod = new Map<string, { count: number; total: number }>()
  for (const p of payments ?? []) {
    const key = p.method === 'upi' ? 'GPay' : String(p.method).toUpperCase()
    const prev = byMethod.get(key) ?? { count: 0, total: 0 }
    byMethod.set(key, { count: prev.count + 1, total: prev.total + Number(p.amount) })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reports" description="Revenue, GST collected, payment methods and operating expenses.">
        <form method="GET" className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="rep-from" className="text-xs">From</Label>
            <Input id="rep-from" name="from" type="date" defaultValue={from ?? ''} className="h-8 bg-background" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="rep-to" className="text-xs">To</Label>
            <Input id="rep-to" name="to" type="date" defaultValue={to ?? ''} className="h-8 bg-background" />
          </div>
          <Button type="submit" size="sm">Filter</Button>
          {(from || to) && (
            <Link href="/admin/reports"><Button type="button" variant="outline" size="sm">Reset</Button></Link>
          )}
        </form>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Paid sales ({paid.length} orders)</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold text-success">{money(revenue)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">GST collected</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">{money(gst)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Expenses &amp; stock</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">{money(expenseTotal + purchaseTotal)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0"><CardTitle className="text-sm text-muted-foreground">Net position</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold">{money(net)}</CardContent>
        </Card>
      </div>

      <Card className="p-2">
        <CardHeader><CardTitle>Verified payments by method</CardTitle></CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Method</TableHead>
              <TableHead className="text-right">Transactions</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {byMethod.size === 0 ? (
              <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">No verified payments in range</TableCell></TableRow>
            ) : (
              Array.from(byMethod.entries()).map(([method, stats]) => (
                <TableRow key={method}>
                  <TableCell className="font-medium">{method}</TableCell>
                  <TableCell className="text-right">{stats.count}</TableCell>
                  <TableCell className="text-right font-semibold">{money(stats.total)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
