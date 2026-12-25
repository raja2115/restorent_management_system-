import { requireRole } from '@/lib/auth'
import { StaffShell } from '@/components/staff/staff-shell'

export default async function KitchenLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireRole(['kitchen', 'super_admin'])
  return <StaffShell staff={staff}>{children}</StaffShell>
}
