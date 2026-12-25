'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Gift, History, LogOut, Phone, Ticket, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PaymentBadge, StatusBadge } from '@/components/staff/status-badge'
import { createCustomerClient } from '@/lib/supabase/customer'
import { dateTime, errorMessage, money } from '@/lib/format'
import { OtpSchema, PhoneSchema } from '@/lib/validation'
import type { CustomerDashboard } from '@/lib/types'

export function CustomerAccountButton({
  className,
  onSignedInName,
}: {
  className?: string
  onSignedInName?: (name: string) => void
}) {
  const supabase = createCustomerClient()
  const [open, setOpen] = useState(false)
  const [userPhone, setUserPhone] = useState<string | null>(null)
  const [step, setStep] = useState<'phone' | 'otp'>('phone')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [dashboard, setDashboard] = useState<CustomerDashboard | null>(null)
  const [dashError, setDashError] = useState<string | null>(null)

  const loadDashboard = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_my_customer_dashboard')
    if (error) {
      setDashError(
        error.message?.includes('get_my_customer_dashboard')
          ? 'Apply migration 006_customer_loyalty_and_pin.sql to enable order history and loyalty.'
          : errorMessage(error),
      )
      return
    }
    setDashError(null)
    const d = data as CustomerDashboard | null
    setDashboard(d)
    if (d?.profile?.full_name) {
      setFullName(d.profile.full_name)
      onSignedInName?.(d.profile.full_name)
    }
  }, [supabase, onSignedInName])

  useEffect(() => {
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      const p = data.session?.user?.phone ?? null
      setUserPhone(p)
      if (data.session?.user) loadDashboard()
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_ev, session) => {
      const p = session?.user?.phone ?? null
      setUserPhone(p)
      if (session?.user) loadDashboard()
      else setDashboard(null)
    })
    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [supabase, loadDashboard])

  async function sendOtp(e: React.FormEvent) {
    e.preventDefault()
    setAuthError(null)
    const parsed = PhoneSchema.safeParse(phone)
    if (!parsed.success) return setAuthError(parsed.error.issues[0].message)
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({ phone: parsed.data })
    setBusy(false)
    if (error) {
      const msg = error.message ?? 'Could not send OTP'
      if (/provider|sms|twilio|disabled|unsupported/i.test(msg)) {
        setAuthError('Phone OTP SMS provider is not configured in Supabase Auth yet. You can continue as a guest.')
      } else {
        setAuthError(msg)
      }
      return
    }
    setStep('otp')
    toast.success('OTP sent to your phone')
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault()
    setAuthError(null)
    const parsedPhone = PhoneSchema.safeParse(phone)
    const parsedOtp = OtpSchema.safeParse(otp)
    if (!parsedPhone.success) return setAuthError(parsedPhone.error.issues[0].message)
    if (!parsedOtp.success) return setAuthError(parsedOtp.error.issues[0].message)
    setBusy(true)
    const { error } = await supabase.auth.verifyOtp({
      phone: parsedPhone.data,
      token: parsedOtp.data,
      type: 'sms',
    })
    setBusy(false)
    if (error) return setAuthError(error.message)
    await supabase.rpc('upsert_customer_profile', { p_full_name: fullName.trim() || null })
    setOtp('')
    setStep('phone')
    toast.success('Signed in')
    loadDashboard()
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.rpc('upsert_customer_profile', { p_full_name: fullName.trim() || null })
    setBusy(false)
    if (error) return toast.error(errorMessage(error))
    toast.success('Profile saved')
    loadDashboard()
  }

  async function signOut() {
    await supabase.auth.signOut()
    setDashboard(null)
    setUserPhone(null)
    toast.success('Signed out. You can continue as guest.')
  }

  const completed = dashboard?.profile?.lifetime_completed_orders ?? 0
  const progress = completed % 10
  const activeVouchers = (dashboard?.vouchers ?? []).filter((v) => v.status === 'active')

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true)
          if (userPhone) loadDashboard()
        }}
        className={className}
      >
        <User className="size-3.5" />
        <span className="max-w-28 truncate">{userPhone ? dashboard?.profile?.full_name || userPhone : 'Account'}</span>
        {activeVouchers.length > 0 && <Badge className="ml-0.5 px-1.5">{activeVouchers.length}</Badge>}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto overflow-x-hidden sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{userPhone ? 'My Account & Loyalty' : 'Sign in with Phone OTP'}</DialogTitle>
            <DialogDescription>
              {userPhone
                ? 'Track your cross-table orders, lifetime milestones and vouchers.'
                : 'Optional: sign in to track all orders and earn rewards every 10 completed orders.'}
            </DialogDescription>
          </DialogHeader>

          {!userPhone ? (
            <div className="flex flex-col gap-4">
              {step === 'phone' ? (
                <form onSubmit={sendOtp} className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="otp-phone">Mobile number (with country code)</Label>
                    <Input
                      id="otp-phone"
                      type="tel"
                      placeholder="+919876543210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                  </div>
                  {authError && (
                    <p role="alert" className="rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
                      {authError}
                    </p>
                  )}
                  <Button type="submit" disabled={busy}>
                    <Phone className="size-4" />
                    {busy ? 'Sending OTP...' : 'Send OTP'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={verifyOtp} className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="otp-code">Enter 6-digit OTP sent to {phone}</Label>
                    <Input
                      id="otp-code"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="123456"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="otp-name">Your name (optional)</Label>
                    <Input id="otp-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={80} />
                  </div>
                  {authError && (
                    <p role="alert" className="rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
                      {authError}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setStep('phone')} disabled={busy}>
                      Back
                    </Button>
                    <Button type="submit" className="flex-1" disabled={busy}>
                      {busy ? 'Verifying...' : 'Verify & sign in'}
                    </Button>
                  </div>
                </form>
              )}
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Continue as guest
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                <span className="font-mono font-medium">{userPhone}</span>
                <Button type="button" variant="ghost" size="xs" onClick={signOut}>
                  <LogOut className="size-3.5" /> Sign out
                </Button>
              </div>

              {dashError && (
                <p className="rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">{dashError}</p>
              )}

              <Card size="sm">
                <CardContent className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Gift className="size-3.5 text-primary" /> Lifetime orders: {completed}
                    </span>
                    <span className="text-muted-foreground">{10 - progress} to next reward</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${progress * 10}%` }} />
                  </div>
                </CardContent>
              </Card>

              <Tabs defaultValue="orders" className="gap-3">
                <TabsList className="w-full">
                  <TabsTrigger value="orders">
                    <History className="size-3.5" /> Orders
                  </TabsTrigger>
                  <TabsTrigger value="vouchers">
                    <Ticket className="size-3.5" /> Vouchers ({activeVouchers.length})
                  </TabsTrigger>
                  <TabsTrigger value="profile">Profile</TabsTrigger>
                </TabsList>

                <TabsContent value="orders" className="flex max-h-60 flex-col gap-2 overflow-y-auto">
                  {(dashboard?.orders ?? []).length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted-foreground">No orders linked to this phone yet.</p>
                  ) : (
                    (dashboard?.orders ?? []).map((o) => (
                      <Link
                        key={o.id}
                        href={`/order/${o.order_code}?token=${encodeURIComponent(o.customer_token)}`}
                        onClick={() => setOpen(false)}
                        className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs hover:bg-muted"
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-bold">{o.order_code}</p>
                          <p className="truncate text-muted-foreground">
                            Table {o.table_label ?? '-'} &middot; {dateTime(o.created_at)}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-semibold">{money(o.total)}</span>
                          <div className="flex gap-1">
                            <StatusBadge status={o.status} />
                            <PaymentBadge status={o.payment_status} />
                          </div>
                        </div>
                      </Link>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="vouchers" className="flex max-h-60 flex-col gap-2 overflow-y-auto">
                  {(dashboard?.vouchers ?? []).length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      No active vouchers yet. Reach 10 completed orders to unlock admin-reviewed rewards.
                    </p>
                  ) : (
                    (dashboard?.vouchers ?? []).map((v) => (
                      <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs">
                        <div>
                          <p className="font-mono font-bold">{v.code}</p>
                          <p className="text-muted-foreground">
                            {money(v.discount_amount)} off
                            {Number(v.min_order_amount) > 0 ? ` · min ${money(v.min_order_amount)}` : ''}
                          </p>
                        </div>
                        <Badge variant={v.status === 'active' ? 'default' : 'outline'}>{v.status}</Badge>
                      </div>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="profile">
                  <form onSubmit={saveProfile} className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="cust-prof-name">Display name</Label>
                      <Input id="cust-prof-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={80} />
                    </div>
                    <Button type="submit" size="sm" disabled={busy}>
                      {busy ? 'Saving...' : 'Save profile'}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
