'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/staff/page-header'
import { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/format'

export type FieldDef = {
  key: string
  label: string
  type: 'text' | 'number' | 'date' | 'boolean'
  required?: boolean
  defaultValue?: string | number | boolean
}

export function SimpleCrudPage({
  title,
  description,
  table,
  select,
  orderBy,
  fields,
  allowDelete = true,
}: {
  title: string
  description: string
  table: string
  select: string
  orderBy: string
  fields: FieldDef[]
  allowDelete?: boolean
}) {
  const supabase = createClient()
  const { data = [], isLoading, error, mutate } = useSWR<Record<string, unknown>[]>(`crud-${table}`, async () => {
    const { data, error } = await supabase.from(table).select(select).order(orderBy, { ascending: true })
    if (error) throw error
    return (data ?? []) as unknown as Record<string, unknown>[]
  })

  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)

  function openNew() {
    const initial: Record<string, unknown> = {}
    for (const f of fields) initial[f.key] = f.defaultValue ?? (f.type === 'boolean' ? true : '')
    setEditingId(null)
    setForm(initial)
    setOpen(true)
  }

  function openEdit(row: Record<string, unknown>) {
    const initial: Record<string, unknown> = {}
    for (const f of fields) initial[f.key] = row[f.key] ?? (f.type === 'boolean' ? false : '')
    setEditingId(String(row.id))
    setForm(initial)
    setOpen(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const payload: Record<string, unknown> = {}
    for (const f of fields) {
      const val = form[f.key]
      if (f.type === 'number') payload[f.key] = Number(val ?? 0)
      else if (f.type === 'boolean') payload[f.key] = Boolean(val)
      else payload[f.key] = String(val ?? '').trim() || null
    }
    const { error } = editingId
      ? await supabase.from(table).update(payload).eq('id', editingId)
      : await supabase.from(table).insert(payload)
    setSaving(false)
    if (error) return toast.error(errorMessage(error))
    toast.success(editingId ? `${title} updated` : `${title} added`)
    setOpen(false)
    setEditingId(null)
    mutate()
  }

  async function remove(id: string) {
    const { error } = await supabase.from(table).delete().eq('id', id)
    if (error) return toast.error(errorMessage(error))
    toast.success('Deleted')
    mutate()
  }

  return (
    <>
      <PageHeader title={title} description={description}>
        <Button onClick={openNew}>
          <Plus className="size-4" /> Add new
        </Button>
      </PageHeader>

      {error ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-destructive">Failed to load {title.toLowerCase()}: {errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
        </Card>
      ) : (
        <Card className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                {fields.map((f) => (
                  <TableHead key={f.key}>{f.label}</TableHead>
                ))}
                <TableHead className="w-24 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={fields.length + 1} className="py-8 text-center text-muted-foreground">
                    Loading...
                  </TableCell>
                </TableRow>
              ) : data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={fields.length + 1} className="py-8 text-center text-muted-foreground">
                    No records yet
                  </TableCell>
                </TableRow>
              ) : (
                data.map((row) => (
                  <TableRow key={String(row.id)}>
                    {fields.map((f) => (
                      <TableCell key={f.key}>
                        {f.type === 'boolean' ? (row[f.key] ? 'Yes' : 'No') : String(row[f.key] ?? '-')}
                      </TableCell>
                    ))}
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon-sm" onClick={() => openEdit(row)} aria-label="Edit">
                          <Pencil className="size-4" />
                        </Button>
                        {allowDelete && (
                          <Button variant="ghost" size="icon-sm" onClick={() => remove(String(row.id))} aria-label="Delete">
                            <Trash2 className="size-4 text-destructive" />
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
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? `Edit ${title}` : `Add ${title}`}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-3">
            {fields.map((f) =>
              f.type === 'boolean' ? (
                <label key={f.key} className="flex items-center justify-between text-sm">
                  {f.label}
                  <Switch checked={Boolean(form[f.key])} onCheckedChange={(v) => setForm((p) => ({ ...p, [f.key]: v }))} />
                </label>
              ) : (
                <div key={f.key} className="flex flex-col gap-1.5">
                  <Label htmlFor={f.key}>{f.label}</Label>
                  <Input
                    id={f.key}
                    type={f.type}
                    step={f.type === 'number' ? 'any' : undefined}
                    required={f.required}
                    value={String(form[f.key] ?? '')}
                    onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                  />
                </div>
              ),
            )}
            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingId ? 'Save changes' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
