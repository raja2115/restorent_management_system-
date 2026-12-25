'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createClient } from '@/lib/supabase/client'
import { ROLE_HOME, type StaffRole } from '@/lib/types'

export function LoginForm({ mode = 'staff' }: { mode?: 'kitchen' | 'staff' }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setLoading(true)
    setError(null)
    const supabase = createClient()
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
    })
    if (error || !data.user) {
      setLoading(false)
      if (error?.status === 429) setError('Too many attempts. Please wait a minute and try again.')
      else if (error?.code === 'email_not_confirmed') setError('Please confirm your email address first.')
      else if (error?.code === 'invalid_credentials' || error?.status === 400) setError('Invalid email or password.')
      else setError('Sign-in failed unexpectedly. Please try again.')
      return
    }
    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select('role, is_active')
      .eq('id', data.user.id)
      .maybeSingle()

    if (pErr || !profile || !profile.is_active) {
      await supabase.auth.signOut()
      setLoading(false)
      setError('Your account has no active staff role. Ask the restaurant admin for access.')
      return
    }

    const role = profile.role as StaffRole
    if (mode === 'kitchen' && role !== 'kitchen') {
      await supabase.auth.signOut()
      setLoading(false)
      setError('This account does not have the Kitchen role. Please use Admin/Staff Login.')
      return
    }
    if (mode === 'staff' && role === 'kitchen') {
      await supabase.auth.signOut()
      setLoading(false)
      setError('Kitchen accounts must sign in using Kitchen Login.')
      return
    }

    router.replace(ROLE_HOME[role] ?? '/login')
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={loading}>
        {loading ? 'Signing in...' : mode === 'kitchen' ? 'Sign in to Kitchen' : 'Sign in'}
      </Button>
    </form>
  )
}
