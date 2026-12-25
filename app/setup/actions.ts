'use server'

import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'

const SetupSchema = z.object({
  restaurant: z.string().trim().min(1).max(120),
  gstin: z.string().trim().max(20).optional(),
  fullName: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(8).max(72),
  sample: z.boolean(),
})

export async function isSetupComplete() {
  const admin = createAdminClient()
  const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'super_admin')
  return (count ?? 0) > 0
}

const SAMPLE = [
  { category: 'Starters', items: [{ name: 'Masala Dosa', price: 140, veg: true, img: '/menu/masala-dosa.png', desc: 'Crisp rice crepe, spiced potato, chutney and sambar.' }] },
  {
    category: 'Mains',
    items: [
      { name: 'Paneer Butter Masala', price: 280, veg: true, img: '/menu/paneer-butter-masala.png', desc: 'Cottage cheese in a rich tomato butter gravy.' },
      { name: 'Hyderabadi Chicken Biryani', price: 340, veg: false, img: '/menu/chicken-biryani.png', desc: 'Dum-cooked basmati, saffron, fried onions, raita.' },
      { name: 'Garden Veg Burger', price: 190, veg: true, img: '/menu/veg-burger.png', desc: 'Vegetable patty, cheese, lettuce, tomato and fries.' },
    ],
  },
  {
    category: 'Desserts & Drinks',
    items: [
      { name: 'Gulab Jamun', price: 110, veg: true, img: '/menu/gulab-jamun.png', desc: 'Four warm milk dumplings in cardamom syrup.' },
      { name: 'Mango Lassi', price: 120, veg: true, img: '/menu/mango-lassi.png', desc: 'Alphonso mango, yogurt, saffron, pistachio.' },
    ],
  },
]

export async function setupRestaurant(input: z.input<typeof SetupSchema>): Promise<{ error?: string }> {
  const parsed = SetupSchema.safeParse(input)
  if (!parsed.success) return { error: 'Please check the form. Password needs at least 8 characters.' }
  if (await isSetupComplete()) return { error: 'Setup has already been completed.' }

  const admin = createAdminClient()
  const v = parsed.data
  const { data: restaurant, error: rErr } = await admin
    .from('restaurants')
    .insert({ name: v.restaurant, gstin: v.gstin || null })
    .select('id')
    .single()
  if (rErr || !restaurant) return { error: 'Could not create the restaurant.' }

  const { data: created, error: uErr } = await admin.auth.admin.createUser({
    email: v.email,
    password: v.password,
    email_confirm: true,
    app_metadata: { role: 'super_admin', restaurant_id: restaurant.id },
    user_metadata: { full_name: v.fullName },
  })
  if (uErr || !created.user) {
    await admin.from('restaurants').delete().eq('id', restaurant.id)
    return { error: uErr?.code === 'email_exists' ? 'That email is already registered.' : 'Could not create the admin account.' }
  }

  const { error: pErr } = await admin.from('profiles').upsert(
    {
      id: created.user.id,
      restaurant_id: restaurant.id,
      full_name: v.fullName,
      email: v.email,
      role: 'super_admin',
      is_active: true,
    },
    { onConflict: 'id' },
  )
  if (pErr) {
    await admin.auth.admin.deleteUser(created.user.id)
    await admin.from('restaurants').delete().eq('id', restaurant.id)
    return { error: 'Could not initialize the admin profile.' }
  }

  if (v.sample) {
    for (const [i, group] of SAMPLE.entries()) {
      const { data: cat } = await admin
        .from('categories')
        .insert({ restaurant_id: restaurant.id, name: group.category, sort_order: i })
        .select('id')
        .single()
      await admin.from('menu_items').insert(
        group.items.map((it) => ({
          restaurant_id: restaurant.id,
          category_id: cat?.id ?? null,
          name: it.name,
          description: it.desc,
          price: it.price,
          is_veg: it.veg,
          image_url: it.img,
        })),
      )
    }
    await admin.from('dining_tables').insert(
      Array.from({ length: 6 }, (_, i) => ({
        restaurant_id: restaurant.id,
        label: `T${i + 1}`,
        seats: i < 4 ? 4 : 6,
        pos_x: (i % 3) * 4,
        pos_y: Math.floor(i / 3) * 4,
      })),
    )
  }
  return {}
}
