import { requireRole } from '@/lib/auth'
import { PageHeader } from '@/components/staff/page-header'
import { WaiterFloorPlan } from '@/components/waiter/floor-plan'

export default async function WaiterPage() {
  await requireRole(['waiter', 'super_admin'])
  return (
    <>
      <PageHeader title="Floor plan" description="Live table status, ready dishes and serving workflow." />
      <WaiterFloorPlan />
    </>
  )
}
