import { requireRole } from '@/lib/auth'
import { StaffShell } from '@/components/staff/staff-shell'

export default async function CashierLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireRole(['cashier', 'super_admin'])
  return <StaffShell staff={staff}>{children}</StaffShell>
}
