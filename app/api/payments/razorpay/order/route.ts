import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { createRazorpayOrder, razorpayConfigured } from '@/lib/razorpay'

const BodySchema = z.object({
  order_code: z.string().trim().min(4).max(20),
  customer_token: z.string().trim().min(16).max(120),
})

export async function POST(req: Request) {
  if (!razorpayConfigured()) {
    return NextResponse.json({ error: 'Online payments are not configured.' }, { status: 503 })
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const admin = createAdminClient()
  const { data: order } = await admin
    .from('orders')
    .select('id, restaurant_id, order_code, total, status, payment_status, restaurants(name)')
    .eq('order_code', parsed.data.order_code.toUpperCase())
    .eq('customer_token', parsed.data.customer_token)
    .maybeSingle()

  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  if (order.status === 'cancelled') return NextResponse.json({ error: 'Order is cancelled' }, { status: 400 })
  if (order.payment_status === 'paid') return NextResponse.json({ error: 'Order is already paid' }, { status: 400 })

  const amountPaise = Math.round(Number(order.total) * 100)
  if (amountPaise <= 0) return NextResponse.json({ error: 'Invalid order amount' }, { status: 400 })

  const { data: existingPending } = await admin
    .from('payments')
    .select('id, provider_order_id, amount')
    .eq('order_id', order.id)
    .eq('status', 'pending')
    .maybeSingle()

  let providerOrderId = existingPending?.provider_order_id ?? null
  if (existingPending && Number(existingPending.amount) !== Number(order.total)) {
    await admin.from('payments').update({ status: 'failed' }).eq('id', existingPending.id)
    providerOrderId = null
  }

  if (!providerOrderId) {
    const rzpOrder = await createRazorpayOrder(amountPaise, order.order_code, `${order.id}-${amountPaise}-${Date.now()}`)
    providerOrderId = rzpOrder.id
    const { error: insertErr } = await admin.from('payments').insert({
      restaurant_id: order.restaurant_id,
      order_id: order.id,
      method: 'online',
      amount: order.total,
      status: 'pending',
      provider_order_id: providerOrderId,
    })
    if (insertErr) return NextResponse.json({ error: 'Could not create payment record' }, { status: 500 })
  }

  const restaurantRel = order.restaurants as unknown as { name?: string } | null
  return NextResponse.json({
    keyId: process.env.RAZORPAY_KEY_ID,
    providerOrderId,
    amountPaise,
    currency: 'INR',
    orderCode: order.order_code,
    restaurantName: restaurantRel?.name ?? 'RestroFlow',
  })
}
