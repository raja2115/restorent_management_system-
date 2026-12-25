'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Ban, CheckCircle2, Ticket, Users, XCircle } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { createClient } from '@/lib/supabase/client'
import { dateTime, errorMessage, money } from '@/lib/format'
import type { CustomerLoyaltyAccount, LoyaltyMilestone, LoyaltyVoucher } from '@/lib/types'

export default function AdminLoyaltyPage() {
  const supabase = createClient()
  const [missingMigration, setMissingMigration] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [draftMilestone, setDraftMilestone] = useState<LoyaltyMilestone | null>(null)
  const [discountAmount, setDiscountAmount] = useState('100')
  const [minOrder, setMinOrder] = useState('300')
  const [expiresDays, setExpiresDays] = useState('30')

  const { data: accounts = [], isLoading: aLoading } = useSWR<CustomerLoyaltyAccount[]>(
    'admin-loyalty-accounts',
    async () => {
      const { data, error } = await supabase
        .from('customer_loyalty_accounts')
        .select('id, restaurant_id, phone_normalized, display_name, lifetime_completed_orders, updated_at')
        .order('lifetime_completed_orders', { ascending: false })
        .limit(100)
      if (error) {
        if (error.message?.includes('customer_loyalty_accounts')) {
          setMissingMigration(true)
          return []
        }
        throw error
      }
      return (data ?? []) as CustomerLoyaltyAccount[]
    },
  )

  const { data: milestones = [], isLoading: mLoading, mutate: mutateM } = useSWR<LoyaltyMilestone[]>(
    'admin-loyalty-milestones',
    async () => {
      const res = await supabase
        .from('loyalty_milestones')
        .select('id, restaurant_id, customer_id, loyalty_account_id, customer_phone, customer_name, milestone_number, status, review_note, created_at')
        .order('created_at', { ascending: false })
        .limit(100)
      if (!res.error) return (res.data ?? []) as LoyaltyMilestone[]
      if (res.error.message?.includes('customer_phone')) {
        setMissingMigration(true)
        const fb = await supabase
          .from('loyalty_milestones')
          .select('id, restaurant_id, customer_id, milestone_number, status, review_note, created_at')
          .order('created_at', { ascending: false })
          .limit(100)
        if (fb.error) throw fb.error
        return (fb.data ?? []) as LoyaltyMilestone[]
      }
      throw res.error
    },
  )

  const { data: vouchers = [], isLoading: vLoading, mutate: mutateV } = useSWR<LoyaltyVoucher[]>(
    'admin-loyalty-vouchers',
    async () => {
      const res = await supabase
        .from('loyalty_vouchers')
        .select('id, restaurant_id, customer_id, loyalty_account_id, customer_phone, milestone_id, code, discount_amount, min_order_amount, status, expires_at, redeemed_at, created_at')
        .order('created_at', { ascending: false })
        .limit(100)
      if (!res.error) return (res.data ?? []) as LoyaltyVoucher[]
      if (res.error.message?.includes('customer_phone')) {
        const fb = await supabase
          .from('loyalty_vouchers')
          .select('id, restaurant_id, customer_id, milestone_id, code, discount_amount, min_order_amount, status, expires_at, redeemed_at, created_at')
          .order('created_at', { ascending: false })
          .limit(100)
        if (fb.error) throw fb.error
        return (fb.data ?? []) as LoyaltyVoucher[]
      }
      throw res.error
    },
  )

  async function review(id: string, decision: 'approved' | 'rejected') {
    setBusyId(id)
    const { error } = await supabase.rpc('admin_review_milestone', { p_milestone: id, p_decision: decision, p_note: null })
    setBusyId(null)
    if (error) return toast.error(errorMessage(error))
    toast.success(`Milestone ${decision}`)
    mutateM()
  }

  async function createDraft(e: React.FormEvent) {
    e.preventDefault()
    if (!draftMilestone) return
    setBusyId(draftMilestone.id)
    const { data, error } = await supabase.rpc('admin_create_voucher_draft', {
      p_milestone: draftMilestone.id,
      p_discount_amount: Number(discountAmount),
      p_min_order_amount: Number(minOrder),
      p_expires_days: Number(expiresDays),
    })
    setBusyId(null)
    if (error) return toast.error(errorMessage(error))
    const code = (data as { code?: string } | null)?.code ?? ''
    toast.success(`Draft voucher ${code} created. Activate it from the Vouchers tab.`)
    setDraftMilestone(null)
    mutateM()
    mutateV()
  }

  async function activateVoucher(id: string) {
    setBusyId(id)
    const { error } = await supabase.rpc('admin_activate_voucher', { p_voucher: id })
    setBusyId(null)
    if (error) return toast.error(errorMessage(error))
    toast.success('Voucher activated')
    mutateV()
  }

  async function revokeVoucher(id: string) {
    setBusyId(id)
    const { error } = await supabase.rpc('admin_revoke_voucher', { p_voucher: id })
    setBusyId(null)
    if (error) return toast.error(errorMessage(error))
    toast.success('Voucher revoked')
    mutateV()
  }

  const pendingCount = milestones.filter((m) => m.status === 'pending_review').length
  const draftCount = vouchers.filter((v) => v.status === 'draft').length

  return (
    <>
      <PageHeader
        title="Loyalty & vouchers"
        description="Phone-grouped completed orders (every 10 orders milestone) and two-stage single-use vouchers."
      />

      {missingMigration && (
        <Card className="mb-4 border-primary/40 bg-accent/50 px-4 py-3 text-xs text-accent-foreground">
          Run <span className="font-mono font-semibold">supabase/migrations/008_phone_loyalty_no_otp.sql</span> in Supabase SQL Editor
          to enable phone-grouped loyalty without OTP.
        </Card>
      )}

      <Tabs defaultValue="milestones" className="gap-4">
        <TabsList>
          <TabsTrigger value="milestones">
            Milestones <Badge variant={pendingCount > 0 ? 'default' : 'outline'}>{milestones.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="vouchers">
            Vouchers <Badge variant={draftCount > 0 ? 'default' : 'outline'}>{vouchers.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="customers">
            <Users className="size-3.5" /> Customers <Badge variant="outline">{accounts.length}</Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="milestones">
          <Card className="p-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Milestone</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reached</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mLoading ? (
                  <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
                ) : milestones.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No milestones yet</TableCell></TableRow>
                ) : (
                  milestones.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-medium">{m.customer_name || (m.customer_id ? m.customer_id.slice(0, 8) : '-')}</TableCell>
                      <TableCell className="font-mono text-xs">{m.customer_phone ?? '-'}</TableCell>
                      <TableCell className="font-semibold">{m.milestone_number} orders</TableCell>
                      <TableCell><Badge variant={m.status === 'pending_review' ? 'default' : 'outline'}>{m.status}</Badge></TableCell>
                      <TableCell className="text-xs text-muted-foreground">{dateTime(m.created_at)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {m.status === 'pending_review' && (
                            <>
                              <Button size="xs" disabled={busyId === m.id} onClick={() => review(m.id, 'approved')}>
                                <CheckCircle2 className="size-3.5" /> Approve
                              </Button>
                              <Button size="xs" variant="destructive" disabled={busyId === m.id} onClick={() => review(m.id, 'rejected')}>
                                <XCircle className="size-3.5" /> Reject
                              </Button>
                            </>
                          )}
                          {m.status === 'approved' && (
                            <Button size="xs" variant="outline" onClick={() => setDraftMilestone(m)}>
                              <Ticket className="size-3.5" /> Create draft voucher
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="vouchers">
          <Card className="p-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead className="text-right">Discount</TableHead>
                  <TableHead className="text-right">Min order</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vLoading ? (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
                ) : vouchers.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No vouchers issued yet</TableCell></TableRow>
                ) : (
                  vouchers.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="font-mono font-bold">{v.code}</TableCell>
                      <TableCell className="font-mono text-xs">{v.customer_phone ?? '-'}</TableCell>
                      <TableCell className="text-right font-semibold">{money(v.discount_amount)}</TableCell>
                      <TableCell className="text-right">{money(v.min_order_amount)}</TableCell>
                      <TableCell><Badge variant={v.status === 'active' ? 'default' : 'outline'}>{v.status}</Badge></TableCell>
                      <TableCell className="text-xs text-muted-foreground">{v.expires_at ? dateTime(v.expires_at) : 'No expiry'}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {v.status === 'draft' && (
                            <Button size="xs" disabled={busyId === v.id} onClick={() => activateVoucher(v.id)}>
                              Activate
                            </Button>
                          )}
                          {(v.status === 'draft' || v.status === 'active') && (
                            <Button size="xs" variant="destructive" disabled={busyId === v.id} onClick={() => revokeVoucher(v.id)}>
                              <Ban className="size-3.5" /> Revoke
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="customers">
          <Card className="p-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead className="text-right">Completed orders</TableHead>
                  <TableHead>Last order</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aLoading ? (
                  <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
                ) : accounts.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No completed customer orders yet</TableCell></TableRow>
                ) : (
                  accounts.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.display_name || '-'}</TableCell>
                      <TableCell className="font-mono text-xs">{a.phone_normalized}</TableCell>
                      <TableCell className="text-right font-semibold">{a.lifetime_completed_orders}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{dateTime(a.updated_at)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(draftMilestone)} onOpenChange={(o) => !o && setDraftMilestone(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue draft voucher</DialogTitle>
            <DialogDescription>
              Step 1 of 2: create a draft voucher for milestone {draftMilestone?.milestone_number} orders. Activate it from the Vouchers tab when ready.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createDraft} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v-disc">Discount amount (INR)</Label>
              <Input id="v-disc" type="number" min={1} step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v-min">Minimum order subtotal (INR)</Label>
              <Input id="v-min" type="number" min={0} step="0.01" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v-exp">Validity (days, 0 = no expiry)</Label>
              <Input id="v-exp" type="number" min={0} max={365} value={expiresDays} onChange={(e) => setExpiresDays(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={Boolean(busyId)}>Create draft</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
