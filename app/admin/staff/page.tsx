'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Pencil, Plus } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createClient } from '@/lib/supabase/client'
import { createStaffAccount, updateStaffAccount } from '@/app/admin/staff/actions'
import { errorMessage } from '@/lib/format'
import { ROLE_LABEL, type StaffProfile, type StaffRole } from '@/lib/types'

export default function AdminStaffPage() {
  const supabase = createClient()
  const { data: me } = useSWR('admin-me', async () => {
    const { data } = await supabase.auth.getUser()
    return data.user?.id ?? null
  })
  const { data: staff = [], isLoading, error, mutate } = useSWR<StaffProfile[]>('admin-staff', async () => {
    const { data, error } = await supabase.from('profiles').select('id, restaurant_id, full_name, email, role, is_active').order('role')
    if (error) throw error
    return (data ?? []) as StaffProfile[]
  })

  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<StaffProfile | null>(null)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<StaffRole>('waiter')
  const [busy, setBusy] = useState(false)

  function openAdd() {
    setEditing(null)
    setFullName('')
    setEmail('')
    setPassword('')
    setRole('waiter')
    setOpen(true)
  }

  function openEdit(member: StaffProfile) {
    setEditing(member)
    setFullName(member.full_name ?? '')
    setEmail(member.email ?? '')
    setPassword('')
    setRole(member.role)
    setOpen(true)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const res = editing
      ? await updateStaffAccount({ id: editing.id, fullName, role })
      : await createStaffAccount({ fullName, email, password, role })
    setBusy(false)
    if (res.error) return toast.error(res.error)
    toast.success(editing ? 'Staff account updated' : 'Staff account created')
    setOpen(false)
    mutate()
  }

  async function toggleActive(member: StaffProfile) {
    if (member.id === me) return
    const { error } = await supabase
      .from('profiles')
      .update({ is_active: !member.is_active })
      .eq('id', member.id)
      .eq('restaurant_id', member.restaurant_id)
    if (error) return toast.error(errorMessage(error))
    mutate()
  }

  return (
    <>
      <PageHeader title="Staff" description="Manage kitchen, cashier, waiter and admin accounts.">
        <Button onClick={openAdd}>
          <Plus className="size-4" /> Add staff
        </Button>
      </PageHeader>
      {error ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-destructive">Failed to load staff: {errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
        </Card>
      ) : (
        <Card className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Active</TableHead>
                <TableHead className="w-16 text-right">Edit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
              ) : staff.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No staff accounts</TableCell></TableRow>
              ) : (
                staff.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">
                      {m.full_name || '-'} {m.id === me && <Badge variant="secondary">You</Badge>}
                    </TableCell>
                    <TableCell>{m.email}</TableCell>
                    <TableCell><Badge variant="outline">{ROLE_LABEL[m.role]}</Badge></TableCell>
                    <TableCell>
                      <Switch checked={m.is_active} disabled={m.id === me} onCheckedChange={() => toggleActive(m)} />
                    </TableCell>
                    <TableCell className="text-right">
                      {m.id !== me && (
                        <Button variant="ghost" size="icon-sm" onClick={() => openEdit(m)} aria-label={`Edit ${m.full_name || m.email}`}>
                          <Pencil className="size-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? 'Edit staff account' : 'Create staff account'}</DialogTitle></DialogHeader>
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="st-name">Full name</Label>
              <Input id="st-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
            {!editing && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="st-email">Email</Label>
                  <Input id="st-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="st-pass">Temporary password (min 8 chars)</Label>
                  <Input id="st-pass" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
                </div>
              </>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="st-role">Role</Label>
              <select
                id="st-role"
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                <option value="waiter">Waiter</option>
                <option value="kitchen">Kitchen</option>
                <option value="cashier">Cashier</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving...' : editing ? 'Save changes' : 'Create account'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
