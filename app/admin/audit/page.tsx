import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/staff/page-header'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { dateTime } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function AdminAuditPage() {
  const staff = await requireRole(['super_admin'])
  const supabase = await createClient()
  const { data: logs = [] } = await supabase
    .from('audit_logs')
    .select('id, action, table_name, record_id, details, created_at')
    .eq('restaurant_id', staff.restaurant_id)
    .order('created_at', { ascending: false })
    .limit(100)

  return (
    <>
      <PageHeader title="Audit logs" description="Immutable record of staff and system changes." />
      <Card className="p-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Table</TableHead>
              <TableHead>Record ID</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(logs ?? []).length === 0 ? (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No audit entries yet</TableCell></TableRow>
            ) : (
              (logs ?? []).map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="text-xs text-muted-foreground">{dateTime(l.created_at)}</TableCell>
                  <TableCell><Badge variant="outline">{l.action}</Badge></TableCell>
                  <TableCell className="font-mono text-xs">{l.table_name}</TableCell>
                  <TableCell className="font-mono text-xs">{l.record_id ?? '-'}</TableCell>
                  <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                    {l.details ? JSON.stringify(l.details) : '-'}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  )
}
