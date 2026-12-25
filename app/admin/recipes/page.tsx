'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/staff/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/format'

type RecipeRow = { id: string; quantity: number; menu_items: { name: string } | null; inventory_items: { name: string; unit: string } | null }

export default function AdminRecipesPage() {
  const supabase = createClient()
  const { data: recipes = [], mutate } = useSWR<RecipeRow[]>('admin-recipes', async () => {
    const { data, error } = await supabase.from('recipes').select('id, quantity, menu_items(name), inventory_items(name, unit)')
    if (error) throw error
    return (data ?? []) as unknown as RecipeRow[]
  })
  const { data: dishes = [] } = useSWR<{ id: string; name: string }[]>('recipe-dishes', async () => {
    const { data } = await supabase.from('menu_items').select('id, name').order('name')
    return (data ?? []) as { id: string; name: string }[]
  })
  const { data: ingredients = [] } = useSWR<{ id: string; name: string; unit: string }[]>('recipe-ing', async () => {
    const { data } = await supabase.from('inventory_items').select('id, name, unit').order('name')
    return (data ?? []) as { id: string; name: string; unit: string }[]
  })

  const [open, setOpen] = useState(false)
  const [menuItemId, setMenuItemId] = useState('')
  const [inventoryItemId, setInventoryItemId] = useState('')
  const [qty, setQty] = useState('0.1')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase
      .from('recipes')
      .insert({ menu_item_id: menuItemId, inventory_item_id: inventoryItemId, quantity: Number(qty) })
    if (error) return toast.error(errorMessage(error))
    toast.success('Recipe link added')
    setOpen(false)
    mutate()
  }

  async function remove(id: string) {
    const { error } = await supabase.from('recipes').delete().eq('id', id)
    if (error) return toast.error(errorMessage(error))
    mutate()
  }

  return (
    <>
      <PageHeader title="Recipes" description="Link dishes to ingredients so kitchen acceptance deducts stock.">
        <Button onClick={() => setOpen(true)}><Plus className="size-4" /> Link ingredient</Button>
      </PageHeader>
      <Card className="p-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dish</TableHead>
              <TableHead>Ingredient</TableHead>
              <TableHead className="text-right">Qty per serving</TableHead>
              <TableHead className="w-16 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recipes.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.menu_items?.name ?? '-'}</TableCell>
                <TableCell>{r.inventory_items?.name ?? '-'}</TableCell>
                <TableCell className="text-right">{r.quantity} {r.inventory_items?.unit ?? ''}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="icon-sm" onClick={() => remove(r.id)}><Trash2 className="size-4 text-destructive" /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Link dish ingredient</DialogTitle></DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rec-dish">Dish</Label>
              <select id="rec-dish" value={menuItemId} onChange={(e) => setMenuItemId(e.target.value)} required className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm">
                <option value="">Select dish</option>
                {dishes.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rec-ing">Ingredient</Label>
              <select id="rec-ing" value={inventoryItemId} onChange={(e) => setInventoryItemId(e.target.value)} required className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm">
                <option value="">Select ingredient</option>
                {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rec-qty">Quantity</Label>
              <Input id="rec-qty" type="number" step="0.001" min={0.001} value={qty} onChange={(e) => setQty(e.target.value)} required />
            </div>
            <DialogFooter><Button type="submit">Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
