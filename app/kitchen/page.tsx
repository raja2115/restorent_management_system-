import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/staff/page-header'
import { KitchenBoard } from '@/components/kitchen/kitchen-board'

export default async function KitchenPage() {
  await requireRole(['kitchen', 'super_admin'])
  return (
    <>
      <PageHeader title="Kitchen display" description="Live orders. Updates arrive instantly." />
      <KitchenBoard />
    </>
  )
}
