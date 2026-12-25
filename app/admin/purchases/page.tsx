'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createClient } from '@/lib/supabase/client'
import { errorMessage, money } from '@/lib/format'

type PurchaseRow = { id: string; quantity: number; total_cost: number; purchased_on: string; suppliers: { name: string } | null; inventory_items: { name: string; unit: string } | null }

export default function AdminPurchasesPage() {
  const supabase = createClient()
  const { data: purchases = [], mutate } = useSWR<PurchaseRow[]>('admin-purchases', async () => {
    const { data, error } = await supabase
      .from('purchases')
      .select('id, quantity, total_cost, purchased_on, suppliers(name), inventory_items(name, unit)')
      .order('purchased_on', { ascending: false })
    if (error) throw error
    return (data ?? []) as unknown as PurchaseRow[]
  })
  const { data: suppliers = [] } = useSWR<{ id: string; name: string }[]>('pur-sup', async () => {
    const { data } = await supabase.from('suppliers').select('id, name').order('name')
    return (data ?? []) as { id: string; name: string }[]
  })
  const { data: items = [] } = useSWR<{ id: string; name: string; unit: string }[]>('pur-ing', async () => {
    const { data } = await supabase.from('inventory_items').select('id, name, unit').order('name')
    return (data ?? []) as { id: string; name: string; unit: string }[]
  })

  const [open, setOpen] = useState(false)
  const [supplierId, setSupplierId] = useState('')
  const [itemId, setItemId] = useState('')
  const [qty, setQty] = useState('1')
  const [cost, setCost] = useState('0')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('purchases').insert({
      supplier_id: supplierId || null,
      inventory_item_id: itemId,
      quantity: Number(qty),
      total_cost: Number(cost),
    })
    if (error) return toast.error(errorMessage(error))
    toast.success('Purchase logged and stock updated')
    setOpen(false)
    mutate()
  }

  return (
    <>
      <PageHeader title="Purchases" description="Stock purchases automatically add inventory.">
        <Button onClick={() => setOpen(true)}><Plus className="size-4" /> Log purchase</Button>
      </PageHeader>
      <Card className="p-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Ingredient</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {purchases.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{p.purchased_on}</TableCell>
                <TableCell className="font-medium">{p.inventory_items?.name ?? '-'}</TableCell>
                <TableCell>{p.suppliers?.name ?? '-'}</TableCell>
                <TableCell className="text-right">{p.quantity} {p.inventory_items?.unit ?? ''}</TableCell>
                <TableCell className="text-right font-semibold">{money(p.total_cost)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Log stock purchase</DialogTitle></DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pur-item">Ingredient</Label>
              <select id="pur-item" value={itemId} onChange={(e) => setItemId(e.target.value)} required className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm">
                <option value="">Select ingredient</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pur-sup">Supplier</Label>
              <select id="pur-sup" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm">
                <option value="">None</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pur-qty">Quantity</Label>
              <Input id="pur-qty" type="number" step="0.001" min={0.001} value={qty} onChange={(e) => setQty(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pur-cost">Total cost (INR)</Label>
              <Input id="pur-cost" type="number" step="0.01" min={0} value={cost} onChange={(e) => setCost(e.target.value)} required />
            </div>
            <DialogFooter><Button type="submit">Save purchase</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
