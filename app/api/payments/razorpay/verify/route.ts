import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchRazorpayPayment, hmac, razorpayConfigured, safeEqualHex } from '@/lib/razorpay'

const VerifySchema = z.object({
  order_code: z.string().trim().min(4).max(20),
  customer_token: z.string().trim().min(16).max(120),
  razorpay_order_id: z.string().trim().min(6).max(100),
  razorpay_payment_id: z.string().trim().min(6).max(100),
  razorpay_signature: z.string().trim().min(16).max(200),
})

export async function POST(req: Request) {
  if (!razorpayConfigured()) {
    return NextResponse.json({ error: 'Online payments are not configured.' }, { status: 503 })
  }

  const parsed = VerifySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid payment payload' }, { status: 400 })

  const { order_code, customer_token, razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data
  const expectedSig = hmac(process.env.RAZORPAY_KEY_SECRET!, `${razorpay_order_id}|${razorpay_payment_id}`)
  if (!safeEqualHex(expectedSig, razorpay_signature)) {
    return NextResponse.json({ error: 'Invalid payment signature' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: order } = await admin
    .from('orders')
    .select('id')
    .eq('order_code', order_code.toUpperCase())
    .eq('customer_token', customer_token)
    .maybeSingle()
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

  const { data: payRow } = await admin
    .from('payments')
    .select('id')
    .eq('order_id', order.id)
    .eq('provider_order_id', razorpay_order_id)
    .maybeSingle()
  if (!payRow) return NextResponse.json({ error: 'Payment record mismatch' }, { status: 400 })

  const gatewayPayment = await fetchRazorpayPayment(razorpay_payment_id)
  if (
    !gatewayPayment ||
    gatewayPayment.status !== 'captured' ||
    gatewayPayment.currency !== 'INR' ||
    gatewayPayment.order_id !== razorpay_order_id
  ) {
    return NextResponse.json({ error: 'Payment has not been captured by gateway' }, { status: 400 })
  }

  const { error } = await admin.rpc('record_online_payment', {
    p_provider_order_id: razorpay_order_id,
    p_provider_payment_id: razorpay_payment_id,
    p_amount: gatewayPayment.amount / 100,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  return NextResponse.json({ ok: true })
}
