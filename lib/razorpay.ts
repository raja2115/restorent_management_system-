import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

export function isCashAtCounterMode() {
  return (process.env.PAYMENT_MODE ?? 'cash_at_counter') === 'cash_at_counter'
}

export function razorpayConfigured() {
  if (isCashAtCounterMode()) return false
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
}

function authHeader() {
  return 'Basic ' + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')
}

export async function createRazorpayOrder(amountPaise: number, receipt: string, idempotencyKey: string) {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json', 'X-Razorpay-Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
  })
  if (!res.ok) throw new Error('Razorpay order creation failed')
  return (await res.json()) as { id: string; amount: number; currency: string }
}

export async function fetchRazorpayOrderPayment(providerOrderId: string) {
  if (!razorpayConfigured()) return null
  const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(providerOrderId)}/payments`, {
    headers: { Authorization: authHeader() },
    cache: 'no-store',
  })
  if (!res.ok) return null
  const body = (await res.json()) as { items: { id: string; status: string; amount: number; currency: string; order_id: string }[] }
  return body.items.find((p) => p.status === 'captured' && p.currency === 'INR' && p.order_id === providerOrderId) ?? null
}

export async function fetchRazorpayPayment(paymentId: string) {
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authHeader() },
    cache: 'no-store',
  })
  if (!res.ok) return null
  return (await res.json()) as { id: string; status: string; amount: number; currency: string; order_id: string }
}

export function safeEqualHex(a: string, b: string) {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

export function hmac(secret: string, payload: string) {
  return createHmac('sha256', secret).update(payload).digest('hex')
}
