'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { PageHeader } from '@/components/staff/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/format'

type Restaurant = { id: string; name: string; gstin: string | null; address: string | null; phone: string | null; gst_rate: number }

export default function AdminSettingsPage() {
  const supabase = createClient()
  const { data, mutate } = useSWR<Restaurant | null>('admin-restaurant', async () => {
    const { data, error } = await supabase.from('restaurants').select('id, name, gstin, address, phone, gst_rate').maybeSingle()
    if (error) throw error
    return data as Restaurant | null
  })

  const [name, setName] = useState('')
  const [gstin, setGstin] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [gstRate, setGstRate] = useState('5')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!data) return
    setName(data.name)
    setGstin(data.gstin ?? '')
    setAddress(data.address ?? '')
    setPhone(data.phone ?? '')
    setGstRate(String(data.gst_rate))
  }, [data])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!data) return
    setSaving(true)
    const { error } = await supabase
      .from('restaurants')
      .update({
        name: name.trim(),
        gstin: gstin.trim() || null,
        address: address.trim() || null,
        phone: phone.trim() || null,
        gst_rate: Number(gstRate),
      })
      .eq('id', data.id)
    setSaving(false)
    if (error) return toast.error(errorMessage(error))
    toast.success('Restaurant settings updated')
    mutate()
  }

  return (
    <>
      <PageHeader title="Settings" description="Restaurant profile and GST tax rate." />
      <Card className="max-w-xl">
        <CardHeader><CardTitle>Restaurant details</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={save} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-name">Name</Label>
              <Input id="res-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="res-gstin">GSTIN</Label>
                <Input id="res-gstin" value={gstin} onChange={(e) => setGstin(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="res-gst">GST rate (%)</Label>
                <Input id="res-gst" type="number" min={0} max={28} step="0.01" value={gstRate} onChange={(e) => setGstRate(e.target.value)} required />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-phone">Phone</Label>
              <Input id="res-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="res-addr">Address</Label>
              <Input id="res-addr" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <Button type="submit" disabled={saving || !data}>{saving ? 'Saving...' : 'Save changes'}</Button>
          </form>
        </CardContent>
      </Card>
    </>
  )
}
