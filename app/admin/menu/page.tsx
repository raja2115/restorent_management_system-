'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react'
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
import { errorMessage, money, randomId } from '@/lib/format'
import { cn } from '@/lib/utils'

type FoodType = 'veg' | 'non_veg' | 'egg'
type Category = { id: string; name: string }
type MenuItem = {
  id: string
  category_id: string | null
  name: string
  description: string | null
  price: number
  is_veg: boolean
  food_type?: FoodType
  is_available: boolean
  image_url: string | null
  categories: { name: string } | null
}

const FOOD_TYPES: { id: FoodType; label: string }[] = [
  { id: 'veg', label: 'Veg' },
  { id: 'non_veg', label: 'Non-Veg' },
  { id: 'egg', label: 'Egg' },
]

function itemFoodType(item: Pick<MenuItem, 'is_veg' | 'food_type'>): FoodType {
  if (item.food_type === 'veg' || item.food_type === 'non_veg' || item.food_type === 'egg') return item.food_type
  return item.is_veg ? 'veg' : 'non_veg'
}

function FoodTypeBadge({ type }: { type: FoodType }) {
  if (type === 'veg') return <Badge variant="outline">Veg</Badge>
  if (type === 'egg') return <Badge className="bg-accent text-accent-foreground">Egg</Badge>
  return <Badge variant="secondary">Non-Veg</Badge>
}

export default function AdminMenuPage() {
  const supabase = createClient()
  const [hasFoodTypeCol, setHasFoodTypeCol] = useState(true)

  const { data: categories = [] } = useSWR<Category[]>('admin-cats', async () => {
    const { data, error } = await supabase.from('categories').select('id, name').order('sort_order')
    if (error) throw error
    return (data ?? []) as Category[]
  })

  const { data: items = [], isLoading, error, mutate } = useSWR<MenuItem[]>('admin-menu', async () => {
    const full = await supabase
      .from('menu_items')
      .select('id, category_id, name, description, price, is_veg, food_type, is_available, image_url, categories(name)')
      .order('name')
    if (!full.error) {
      setHasFoodTypeCol(true)
      return (full.data ?? []) as unknown as MenuItem[]
    }
    if (full.error.message?.includes('food_type')) {
      setHasFoodTypeCol(false)
      const fallback = await supabase
        .from('menu_items')
        .select('id, category_id, name, description, price, is_veg, is_available, image_url, categories(name)')
        .order('name')
      if (fallback.error) throw fallback.error
      return (fallback.data ?? []) as unknown as MenuItem[]
    }
    throw full.error
  })

  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [description, setDescription] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [foodType, setFoodType] = useState<FoodType>('veg')
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  function openAdd() {
    setEditingId(null)
    setName('')
    setPrice('')
    setCategoryId('')
    setDescription('')
    setImageUrl('')
    setFoodType('veg')
    setOpen(true)
  }

  function openEdit(item: MenuItem) {
    setEditingId(item.id)
    setName(item.name)
    setPrice(String(item.price))
    setCategoryId(item.category_id ?? '')
    setDescription(item.description ?? '')
    setImageUrl(item.image_url ?? '')
    setFoodType(itemFoodType(item))
    setOpen(true)
  }

  async function uploadImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 4 * 1024 * 1024) {
      toast.error('Image must be smaller than 4 MB')
      return
    }
    setUploading(true)
    const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
    const path = `${randomId()}.${ext}`
    const { error } = await supabase.storage.from('menu-images').upload(path, file, { upsert: false })
    setUploading(false)
    if (error) return toast.error(errorMessage(error))
    const { data } = supabase.storage.from('menu-images').getPublicUrl(path)
    setImageUrl(data.publicUrl)
    toast.success('Image uploaded')
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault()
    if (!hasFoodTypeCol && foodType === 'egg') {
      toast.error('Apply migration 004_menu_food_type.sql in Supabase SQL Editor before saving Egg items.')
      return
    }
    setSaving(true)
    const payload: Record<string, unknown> = {
      name: name.trim(),
      price: Number(price),
      category_id: categoryId || null,
      description: description.trim() || null,
      image_url: imageUrl.trim() || null,
      is_veg: foodType === 'veg',
      ...(hasFoodTypeCol ? { food_type: foodType } : {}),
    }
    const { error } = editingId
      ? await supabase.from('menu_items').update(payload).eq('id', editingId)
      : await supabase.from('menu_items').insert(payload)
    setSaving(false)
    if (error) return toast.error(errorMessage(error))
    toast.success(editingId ? 'Menu item updated' : 'Menu item added')
    setOpen(false)
    mutate()
  }

  async function toggleAvail(item: MenuItem) {
    const { error } = await supabase.from('menu_items').update({ is_available: !item.is_available }).eq('id', item.id)
    if (error) return toast.error(errorMessage(error))
    mutate()
  }

  async function remove(id: string) {
    const { error } = await supabase.from('menu_items').delete().eq('id', id)
    if (error) return toast.error(errorMessage(error))
    toast.success('Deleted')
    mutate()
  }

  return (
    <>
      <PageHeader title="Menu items" description="Manage dishes, prices, food types, images and live availability.">
        <Button onClick={openAdd}>
          <Plus className="size-4" /> Add dish
        </Button>
      </PageHeader>

      {!hasFoodTypeCol && (
        <Card className="mb-4 border-primary/40 bg-accent/50 px-4 py-3 text-xs text-accent-foreground">
          Run <span className="font-mono font-semibold">supabase/migrations/004_menu_food_type.sql</span> in Supabase SQL Editor to persist
          <strong> Egg</strong> food type in <span className="font-mono">menu_items.food_type</span>.
        </Card>
      )}

      {error ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-destructive">Failed to load menu: {errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => mutate()}>Retry</Button>
        </Card>
      ) : (
        <Card className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dish</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Available</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Loading...</TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No menu items yet</TableCell>
                </TableRow>
              ) : (
                items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium">{i.name}</TableCell>
                    <TableCell>{i.categories?.name ?? '-'}</TableCell>
                    <TableCell><FoodTypeBadge type={itemFoodType(i)} /></TableCell>
                    <TableCell className="text-right font-semibold">{money(i.price)}</TableCell>
                    <TableCell>
                      <Switch checked={i.is_available} onCheckedChange={() => toggleAvail(i)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon-sm" onClick={() => openEdit(i)} aria-label={`Edit ${i.name}`}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => remove(i.id)} aria-label={`Delete ${i.name}`}>
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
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
          <DialogHeader><DialogTitle>{editingId ? 'Edit menu item' : 'Add menu item'}</DialogTitle></DialogHeader>
          <form onSubmit={saveItem} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dish-name">Name</Label>
              <Input id="dish-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dish-cat">Category</Label>
              <select
                id="dish-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dish-price">Price (INR)</Label>
              <Input id="dish-price" type="number" step="0.01" min={0} value={price} onChange={(e) => setPrice(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dish-desc">Description</Label>
              <Input id="dish-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dish-img">Dish image (optional)</Label>
              <div className="flex items-center gap-2">
                <Input id="dish-img" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="/menu/... or uploaded URL" />
                <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted">
                  <ImagePlus className="size-3.5" />
                  {uploading ? '...' : 'Upload'}
                  <input type="file" accept="image/*" className="sr-only" onChange={uploadImage} disabled={uploading} />
                </label>
              </div>
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-sm font-medium">Food type</legend>
              <div className="grid grid-cols-3 gap-2">
                {FOOD_TYPES.map((ft) => (
                  <button
                    key={ft.id}
                    type="button"
                    aria-pressed={foodType === ft.id}
                    onClick={() => setFoodType(ft.id)}
                    className={cn(
                      'rounded-lg border py-2 text-sm font-medium transition-colors',
                      foodType === ft.id && 'border-primary bg-accent text-accent-foreground',
                    )}
                  >
                    {ft.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <DialogFooter>
              <Button type="submit" disabled={saving || uploading}>
                {saving ? 'Saving...' : editingId ? 'Save changes' : 'Save dish'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
