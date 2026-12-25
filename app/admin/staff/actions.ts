'use server'

import { z } from 'zod'
import { getStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

const RoleSchema = z.enum(['super_admin', 'kitchen', 'cashier', 'waiter'])

const CreateStaffSchema = z.object({
  fullName: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(8).max(72),
  role: RoleSchema,
})

const UpdateStaffSchema = z.object({
  id: z.string().uuid(),
  fullName: z.string().trim().min(1).max(80),
  role: RoleSchema,
})

export async function createStaffAccount(input: z.input<typeof CreateStaffSchema>): Promise<{ error?: string }> {
  const actor = await getStaff()
  if (!actor || actor.role !== 'super_admin') return { error: 'Not authorized' }

  const parsed = CreateStaffSchema.safeParse(input)
  if (!parsed.success) return { error: 'Invalid input. Password requires at least 8 characters.' }

  const admin = createAdminClient()
  const { data, error } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    app_metadata: { role: parsed.data.role, restaurant_id: actor.restaurant_id },
    user_metadata: { full_name: parsed.data.fullName },
  })
  if (error || !data.user) return { error: error?.message ?? 'Could not create staff account' }

  const { error: profErr } = await admin.from('profiles').upsert(
    {
      id: data.user.id,
      restaurant_id: actor.restaurant_id,
      full_name: parsed.data.fullName,
      email: parsed.data.email,
      role: parsed.data.role,
      is_active: true,
    },
    { onConflict: 'id' },
  )
  if (profErr) {
    await admin.auth.admin.deleteUser(data.user.id)
    return { error: profErr.message }
  }
  return {}
}

export async function updateStaffAccount(input: z.input<typeof UpdateStaffSchema>): Promise<{ error?: string }> {
  const actor = await getStaff()
  if (!actor || actor.role !== 'super_admin') return { error: 'Not authorized' }

  const parsed = UpdateStaffSchema.safeParse(input)
  if (!parsed.success) return { error: 'Invalid staff details' }
  if (parsed.data.id === actor.id) return { error: 'You cannot change your own role here' }

  const admin = createAdminClient()
  const { data: target } = await admin
    .from('profiles')
    .select('id, restaurant_id')
    .eq('id', parsed.data.id)
    .eq('restaurant_id', actor.restaurant_id)
    .maybeSingle()
  if (!target) return { error: 'Staff member not found' }

  const { error: authErr } = await admin.auth.admin.updateUserById(parsed.data.id, {
    app_metadata: { role: parsed.data.role, restaurant_id: actor.restaurant_id },
    user_metadata: { full_name: parsed.data.fullName },
  })
  if (authErr) return { error: authErr.message }

  const { error: profErr } = await admin
    .from('profiles')
    .update({ full_name: parsed.data.fullName, role: parsed.data.role })
    .eq('id', parsed.data.id)
    .eq('restaurant_id', actor.restaurant_id)
  if (profErr) return { error: profErr.message }

  return {}
}
