import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/staff/page-header'
import { CashierDesk } from '@/components/cashier/cashier-desk'

export default async function CashierPage() {
  await requireRole(['cashier', 'super_admin'])
  return (
    <>
      <PageHeader title="Billing" description="Search or scan an Order ID, verify payment and confirm collection." />
      <CashierDesk />
    </>
  )
}
