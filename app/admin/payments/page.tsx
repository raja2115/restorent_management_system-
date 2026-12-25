'use client'

import useSWR from 'swr'
import { Download } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createClient } from '@/lib/supabase/client'
import { dateTime, downloadCsv, errorMessage, money } from '@/lib/format'
import type { Payment } from '@/lib/types'

type PaymentRow = Payment & { orders: { order_code: string } | null }

function methodLabel(method: Payment['method']) {
  return method === 'upi' ? 'GPay' : method.toUpperCase()
}

export default function AdminPaymentsPage() {
  const supabase = createClient()
  const { data: payments = [], isLoading, error, mutate } = useSWR<PaymentRow[]>('admin-payments', async () => {
    const { data, error } = await supabase
      .from('payments')
      .select('id, restaurant_id, order_id, method, amount, status, reference, provider_order_id, provider_payment_id, verified_by, verified_at, created_at, orders(order_code)')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) throw error
    return (data ?? []) as unknown as PaymentRow[]
  })

  return (
    <>
      <PageHeader title="Payments" description="Verified Cash and GPay settlements.">
        <Button
          variant="outline"
          disabled={payments.length === 0}
          onClick={() =>
            downloadCsv(
              'restroflow-payments.csv',
              payments.map((p) => ({
                order_code: p.orders?.order_code ?? '',
                method: methodLabel(p.method),
                amount: p.amount,
                status: p.status,
                reference: p.reference ?? p.provider_payment_id ?? '',
                verified_at: p.verified_at ?? '',
              })),
            )
          }
        >
          <Download className="size-4" /> Export CSV
        </Button>
      </PageHeader>
      {error ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-destructive">Failed to load payments: {errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
        </Card>
      ) : (
        <Card className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Verified at</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
              ) : payments.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No payments recorded yet</TableCell></TableRow>
              ) : (
                payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono font-bold">{p.orders?.order_code ?? '-'}</TableCell>
                    <TableCell>{methodLabel(p.method)}</TableCell>
                    <TableCell><Badge variant={p.status === 'verified' ? 'default' : 'outline'}>{p.status}</Badge></TableCell>
                    <TableCell className="font-mono text-xs">{p.reference ?? p.provider_payment_id ?? '-'}</TableCell>
                    <TableCell className="text-right font-semibold">{money(p.amount)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{dateTime(p.verified_at ?? p.created_at)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  )
}
