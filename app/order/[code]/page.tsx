import { createPublicClient } from '@/lib/supabase/public'
import { razorpayConfigured } from '@/lib/razorpay'
import { OrderTracker, type CustomerOrderPayload } from '@/components/customer/order-tracker'

export const dynamic = 'force-dynamic'

export default async function CustomerOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>
  searchParams: Promise<{ token?: string }>
}) {
  const { code } = await params
  const { token } = await searchParams

  let initialOrder: CustomerOrderPayload | null = null
  if (token) {
    const { data } = await createPublicClient().rpc('get_customer_order', { p_code: code.toUpperCase(), p_token: token })
    initialOrder = (data as CustomerOrderPayload | null) ?? null
  }

  return (
    <OrderTracker
      code={code.toUpperCase()}
      initialToken={token ?? null}
      initialOrder={initialOrder}
      onlinePayEnabled={razorpayConfigured()}
    />
  )
}
