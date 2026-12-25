import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { hmac, isCashAtCounterMode, safeEqualHex } from '@/lib/razorpay'

export async function POST(req: Request) {
  if (isCashAtCounterMode()) {
    return NextResponse.json({ error: 'Online payments are disabled.' }, { status: 503 })
  }
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 503 })

  const signature = req.headers.get('x-razorpay-signature') ?? ''
  const rawBody = await req.text()
  if (!signature || !safeEqualHex(hmac(secret, rawBody), signature)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let payload: {
    event?: string
    payload?: {
      payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } }
    }
  }
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
    const entity = payload.payload?.payment?.entity
    if (entity?.id && entity.order_id && typeof entity.amount === 'number' && entity.currency === 'INR') {
      const admin = createAdminClient()
      await admin.rpc('record_online_payment', {
        p_provider_order_id: entity.order_id,
        p_provider_payment_id: entity.id,
        p_amount: entity.amount / 100,
      })
    }
  }

  return NextResponse.json({ received: true })
}
