'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Bell } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useRealtime } from '@/lib/hooks'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'

type Notification = { id: string; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string }

export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const { data = [], mutate } = useSWR('notifications', async () => {
    const { data, error } = await createClient()
      .from('notifications')
      .select('id, title, body, link, is_read, created_at')
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) throw error
    return data as Notification[]
  })

  const onChange = useCallback(async () => {
    const before = new Set(data.map((n) => n.id))
    const next = await mutate()
    const fresh = next?.find((n) => !before.has(n.id) && !n.is_read)
    if (fresh) toast(fresh.title, { description: fresh.body ?? undefined })
  }, [data, mutate])
  useRealtime('notifications', onChange)

  const unread = data.filter((n) => !n.is_read)

  async function markAllRead() {
    if (unread.length === 0) return
    await createClient()
      .from('notifications')
      .update({ is_read: true })
      .in('id', unread.map((n) => n.id))
    mutate()
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications, ${unread.length} unread`}
        aria-expanded={open}
        className="relative rounded-lg p-2 hover:bg-muted"
      >
        <Bell className="size-5" />
        {unread.length > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 flex w-80 flex-col rounded-xl border bg-popover shadow-xl">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <p className="font-semibold">Notifications</p>
            <button type="button" onClick={markAllRead} className="text-xs font-medium text-primary">
              Mark all read
            </button>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {data.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No notifications</li>}
            {data.map((n) => (
              <li key={n.id} className={cn('border-b last:border-0', !n.is_read && 'bg-accent/50')}>
                <Link href={n.link ?? '#'} onClick={() => setOpen(false)} className="flex flex-col gap-0.5 px-4 py-3 hover:bg-muted">
                  <span className="text-sm font-medium">{n.title}</span>
                  {n.body && <span className="text-xs text-muted-foreground">{n.body}</span>}
                  <span className="text-xs text-muted-foreground">{timeAgo(n.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
