import { notFound } from 'next/navigation'
import { createPublicClient } from '@/lib/supabase/public'
import { QrMenu, type TableMenuPayload } from '@/components/customer/qr-menu'

export const dynamic = 'force-dynamic'

export default async function TableMenuPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const { data } = await createPublicClient().rpc('get_table_menu', { p_token: token })
  if (!data) notFound()
  return <QrMenu token={token} menu={data as TableMenuPayload} />
}
