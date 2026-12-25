'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import QRCode from 'qrcode'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Check, Copy, Download, ExternalLink, Pencil, Plus, Printer, QrCode, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/format'
import type { DiningTable } from '@/lib/types'

function resolveQrBaseUrl() {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '')
  if (configured) return configured
  if (typeof window !== 'undefined') return window.location.origin
  return ''
}

export default function AdminTablesPage() {
  const supabase = createClient()
  const { data: tables = [], isLoading, error, mutate } = useSWR<DiningTable[]>('admin-tables', async () => {
    const { data, error } = await supabase
      .from('dining_tables')
      .select('id, restaurant_id, label, seats, qr_token, pos_x, pos_y, status, is_active, created_at')
      .order('pos_y', { ascending: true })
      .order('pos_x', { ascending: true })
      .order('label', { ascending: true })
    if (error) throw error
    return (data ?? []) as DiningTable[]
  })

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [seats, setSeats] = useState('4')
  const [posX, setPosX] = useState('0')
  const [posY, setPosY] = useState('0')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [qrTable, setQrTable] = useState<DiningTable | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [baseUrl, setBaseUrl] = useState<string>('')
  const [qrUrl, setQrUrl] = useState<string>('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setBaseUrl(resolveQrBaseUrl())
  }, [])

  useEffect(() => {
    if (!qrTable) {
      setQrDataUrl('')
      setQrUrl('')
      setCopied(false)
      return
    }
    const url = `${resolveQrBaseUrl()}/t/${qrTable.qr_token}`
    setQrUrl(url)
    QRCode.toDataURL(url, { width: 320, margin: 2 }).then(setQrDataUrl).catch(() => setQrDataUrl(''))
  }, [qrTable])

  async function copyQrUrl() {
    if (!qrUrl) return
    await navigator.clipboard.writeText(qrUrl)
    setCopied(true)
    toast.success('QR URL copied')
    setTimeout(() => setCopied(false), 2000)
  }

  function openAdd() {
    setEditingId(null)
    setLabel('')
    setSeats('4')
    setPosX(String((tables.length % 3) * 4))
    setPosY(String(Math.floor(tables.length / 3) * 4))
    setIsActive(true)
    setFormOpen(true)
  }

  function openEdit(t: DiningTable) {
    setEditingId(t.id)
    setLabel(t.label)
    setSeats(String(t.seats))
    setPosX(String(t.pos_x))
    setPosY(String(t.pos_y))
    setIsActive(t.is_active)
    setFormOpen(true)
  }

  async function saveTable(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const payload = {
      label: label.trim(),
      seats: Number(seats),
      pos_x: Number(posX),
      pos_y: Number(posY),
      is_active: isActive,
    }
    const { error } = editingId
      ? await supabase.from('dining_tables').update(payload).eq('id', editingId)
      : await supabase.from('dining_tables').insert(payload)
    setSaving(false)
    if (error) return toast.error(errorMessage(error))
    toast.success(editingId ? `Table ${label} updated` : `Table ${label} created`)
    setFormOpen(false)
    mutate()
  }

  async function deleteTable(t: DiningTable) {
    const { error } = await supabase.from('dining_tables').delete().eq('id', t.id)
    if (error) return toast.error(errorMessage(error))
    toast.success(`Table ${t.label} removed`)
    mutate()
  }

  return (
    <>
      <PageHeader title="Tables & QR codes" description="Manage dining tables and generate permanent scannable QR ordering links.">
        <Button onClick={openAdd}>
          <Plus className="size-4" /> Add table
        </Button>
      </PageHeader>

      {error ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-destructive">Failed to load tables: {errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
        </Card>
      ) : isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading tables...</Card>
      ) : tables.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">No dining tables yet. Add one to generate a QR code.</Card>
      ) : (
        <div className={qrTable ? 'no-print grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}>
          {tables.map((t) => (
            <Card key={t.id} className={!t.is_active ? 'opacity-60' : undefined}>
              <CardHeader className="flex flex-row items-start justify-between pb-0">
                <div>
                  <CardTitle className="text-xl font-bold">{t.label}</CardTitle>
                  <p className="text-xs text-muted-foreground">{t.seats} seats</p>
                </div>
                <div className="flex items-center gap-1">
                  {!t.is_active && <Badge variant="secondary">Inactive</Badge>}
                  <Badge variant={t.status === 'occupied' ? 'default' : 'outline'}>
                    {t.status === 'occupied' ? 'Occupied' : 'Available'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-xs text-muted-foreground">
                <p className="truncate font-mono">{baseUrl ? `${baseUrl}/t/${t.qr_token}` : `/t/${t.qr_token}`}</p>
              </CardContent>
              <CardFooter className="justify-between gap-2">
                <Button variant="outline" size="sm" onClick={() => setQrTable(t)}>
                  <QrCode className="size-4" /> QR code
                </Button>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon-sm" onClick={() => openEdit(t)} aria-label={`Edit ${t.label}`}>
                    <Pencil className="size-4" />
                  </Button>
                  <Link href={baseUrl ? `${baseUrl}/t/${t.qr_token}` : `/t/${t.qr_token}`} target="_blank">
                    <Button variant="ghost" size="icon-sm" aria-label={`Open menu for ${t.label}`}>
                      <ExternalLink className="size-4" />
                    </Button>
                  </Link>
                  <Button variant="ghost" size="icon-sm" onClick={() => deleteTable(t)} aria-label={`Delete ${t.label}`}>
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? `Edit table ${label}` : 'Add dining table'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveTable} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tbl-label">Table label</Label>
              <Input id="tbl-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. T7" required />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tbl-seats">Seats</Label>
                <Input id="tbl-seats" type="number" min={1} max={30} value={seats} onChange={(e) => setSeats(e.target.value)} required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tbl-x">Grid X (0-11)</Label>
                <Input id="tbl-x" type="number" min={0} max={11} value={posX} onChange={(e) => setPosX(e.target.value)} required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tbl-y">Grid Y (0-11)</Label>
                <Input id="tbl-y" type="number" min={0} max={11} value={posY} onChange={(e) => setPosY(e.target.value)} required />
              </div>
            </div>
            <label className="flex items-center justify-between text-sm">
              Active for QR ordering
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </label>
            <DialogFooter>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : editingId ? 'Save changes' : 'Create table'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(qrTable)} onOpenChange={(o) => !o && setQrTable(null)}>
        <DialogContent>
          {qrTable && (
            <>
              <DialogHeader>
                <DialogTitle>Table {qrTable.label} QR Code</DialogTitle>
                <DialogDescription>Guests scan this permanent code to browse the menu and place orders.</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col items-center gap-3 py-2">
                {qrDataUrl && <img src={qrDataUrl} alt={`QR code for Table ${qrTable.label}`} className="size-64 rounded-lg border p-2" />}
                <p className="text-center font-mono text-xs text-muted-foreground break-all">{qrUrl}</p>
              </div>
              <DialogFooter className="no-print flex-wrap">
                <Button variant="outline" onClick={copyQrUrl}>
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copied ? 'Copied' : 'Copy URL'}
                </Button>
                {qrDataUrl && (
                  <a href={qrDataUrl} download={`table-${qrTable.label}-qr.png`}>
                    <Button variant="outline">
                      <Download className="size-4" /> Download
                    </Button>
                  </a>
                )}
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer className="size-4" /> Print QR
                </Button>
                <Link href={qrUrl || `/t/${qrTable.qr_token}`} target="_blank">
                  <Button>Open customer menu</Button>
                </Link>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
