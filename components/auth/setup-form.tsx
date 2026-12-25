'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { setupRestaurant } from '@/app/setup/actions'

export function SetupForm() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [sample, setSample] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setLoading(true)
    setError(null)
    const res = await setupRestaurant({
      restaurant: String(f.get('restaurant')),
      gstin: String(f.get('gstin') ?? ''),
      fullName: String(f.get('fullName')),
      email: String(f.get('email')),
      password: String(f.get('password')),
      sample,
    })
    setLoading(false)
    if (res.error) return setError(res.error)
    toast.success('Restaurant created. Sign in with your new account.')
    router.push('/login')
  }

  const fields = [
    { name: 'restaurant', label: 'Restaurant name', type: 'text', required: true },
    { name: 'gstin', label: 'GSTIN (optional)', type: 'text', required: false },
    { name: 'fullName', label: 'Your name', type: 'text', required: true },
    { name: 'email', label: 'Admin email', type: 'email', required: true },
    { name: 'password', label: 'Password (min 8 characters)', type: 'password', required: true },
  ]

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {fields.map((f) => (
        <div key={f.name} className="flex flex-col gap-2">
          <Label htmlFor={f.name}>{f.label}</Label>
          <Input id={f.name} name={f.name} type={f.type} required={f.required} minLength={f.name === 'password' ? 8 : undefined} />
        </div>
      ))}
      <label className="flex items-center justify-between gap-3 text-sm">
        Add sample menu and 6 tables
        <Switch checked={sample} onCheckedChange={setSample} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={loading}>
        {loading ? 'Creating...' : 'Create restaurant'}
      </Button>
    </form>
  )
}
