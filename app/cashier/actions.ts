'use server'

import { getStaff } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchRazorpayOrderPayment } from '@/lib/razorpay'

export async function reconcileOnlinePayment(orderId: string): Promise<{ error?: string; message?: string }> {
  const staff = await getStaff()
  if (!staff || !['cashier', 'super_admin'].includes(staff.role)) return { error: 'Not authorized' }
  if (typeof orderId !== 'string' || !/^[0-9a-f-]{36}$/.test(orderId)) return { error: 'Invalid order' }

  const admin = createAdminClient()
  const { data: pending } = await admin
    .from('payments')
    .select('id, provider_order_id, amount, created_at')
    .eq('order_id', orderId)
    .eq('restaurant_id', staff.restaurant_id)
    .eq('status', 'pending')
  if (!pending || pending.length === 0) return { message: 'No online payment in progress' }

  for (const p of pending) {
    const captured = p.provider_order_id ? await fetchRazorpayOrderPayment(p.provider_order_id) : null
    if (captured) {
      const { error } = await admin.rpc('record_online_payment', {
        p_provider_order_id: p.provider_order_id,
        p_provider_payment_id: captured.id,
        p_amount: captured.amount / 100,
      })
      if (error) return { error: 'Online payment found but could not be recorded' }
      return { message: 'Online payment was received and is now verified' }
    }
    const ageMs = Date.now() - new Date(p.created_at).getTime()
    if (ageMs < 2 * 60 * 1000) return { error: 'The customer started paying online less than 2 minutes ago. Please wait.' }
    await admin.from('payments').update({ status: 'failed' }).eq('id', p.id).eq('status', 'pending')
  }
  return { message: 'Abandoned online attempt cleared. You can record the payment now.' }
}
