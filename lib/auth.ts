import 'server-only'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ROLE_HOME, type StaffProfile, type StaffRole } from '@/lib/types'

export { ROLE_HOME }

export async function getStaff(): Promise<StaffProfile | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase
    .from('profiles')
    .select('id, restaurant_id, full_name, email, role, is_active')
    .eq('id', user.id)
    .maybeSingle()
  if (!data || !data.is_active) return null
  return data as StaffProfile
}

export async function requireRole(roles: StaffRole[]): Promise<StaffProfile> {
  const staff = await getStaff()
  if (!staff) redirect('/login?error=no_access')
  if (!roles.includes(staff.role)) redirect(ROLE_HOME[staff.role])
  return staff
}
