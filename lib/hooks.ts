'use client'

import { useEffect } from 'react'
import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'
import { KITCHEN_ORDER_SELECT, ORDER_SELECT, type KitchenOrder, type Order, type OrderStatus } from '@/lib/types'

export function useRealtime(table: string, onChange: () => void) {
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel(`rt-${table}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, () => onChange())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [table, onChange])
}

export function useOrders(statuses: OrderStatus[], limit = 100, ascending = true) {
  const key = ['orders', statuses.join(','), limit, ascending]
  const swr = useSWR(key, async () => {
    const base = createClient().from('orders').select(ORDER_SELECT)
    const filtered = statuses.includes('dispatched')
      ? base.not('status', 'in', '(completed,cancelled)')
      : base.in('status', statuses)
    const { data, error } = await filtered.order('created_at', { ascending }).limit(limit)
    if (error) throw error
    return (data ?? []) as unknown as Order[]
  })
  const { mutate } = swr
  useRealtime('orders', mutate as () => void)
  return swr
}

export function useKitchenOrders(limit = 100) {
  const swr = useSWR(['kitchen-orders', limit], async () => {
    const { data, error } = await createClient()
      .from('orders')
      .select(KITCHEN_ORDER_SELECT)
      .not('status', 'in', '(completed,cancelled)')
      .order('created_at', { ascending: true })
      .limit(limit)
    if (error) throw error
    return (data ?? []) as unknown as KitchenOrder[]
  })
  const { mutate } = swr
  useRealtime('orders', mutate as () => void)
  return swr
}

export function useRows<T>(key: string, query: () => PromiseLike<{ data: unknown; error: unknown }>) {
  return useSWR<T[]>(key, async () => {
    const { data, error } = await query()
    if (error) throw error
    return (data ?? []) as T[]
  })
}
