'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  BarChart3, Boxes, ChefHat, ClipboardList, CreditCard, Gift, LayoutDashboard, LayoutGrid, LogOut, Menu as MenuIcon,
  Receipt, ScrollText, Settings, ShoppingCart, Soup, Tags, Truck, Users, Wallet, X, BookOpen,
} from 'lucide-react'
import { Logo } from '@/components/logo'
import { NotificationBell } from '@/components/staff/notification-bell'
import { createClient } from '@/lib/supabase/client'
import { ROLE_LABEL, type StaffProfile, type StaffRole } from '@/lib/types'
import { cn } from '@/lib/utils'

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; roles: StaffRole[] }

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Operations',
    items: [
      { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, roles: ['super_admin'] },
      { href: '/kitchen', label: 'Kitchen display', icon: ChefHat, roles: ['super_admin', 'kitchen'] },
      { href: '/cashier', label: 'Billing', icon: Receipt, roles: ['super_admin', 'cashier'] },
      { href: '/waiter', label: 'Floor plan', icon: LayoutGrid, roles: ['super_admin', 'waiter'] },
      { href: '/admin/orders', label: 'Orders', icon: ClipboardList, roles: ['super_admin'] },
      { href: '/admin/payments', label: 'Payments', icon: CreditCard, roles: ['super_admin'] },
      { href: '/admin/loyalty', label: 'Loyalty & vouchers', icon: Gift, roles: ['super_admin'] },
    ],
  },
  {
    section: 'Catalog',
    items: [
      { href: '/admin/categories', label: 'Categories', icon: Tags, roles: ['super_admin'] },
      { href: '/admin/menu', label: 'Menu items', icon: Soup, roles: ['super_admin'] },
      { href: '/admin/tables', label: 'Tables & QR', icon: LayoutGrid, roles: ['super_admin'] },
    ],
  },
  {
    section: 'Back office',
    items: [
      { href: '/admin/inventory', label: 'Inventory', icon: Boxes, roles: ['super_admin'] },
      { href: '/admin/recipes', label: 'Recipes', icon: BookOpen, roles: ['super_admin'] },
      { href: '/admin/suppliers', label: 'Suppliers', icon: Truck, roles: ['super_admin'] },
      { href: '/admin/purchases', label: 'Purchases', icon: ShoppingCart, roles: ['super_admin'] },
      { href: '/admin/expenses', label: 'Expenses', icon: Wallet, roles: ['super_admin'] },
      { href: '/admin/reports', label: 'Reports', icon: BarChart3, roles: ['super_admin'] },
      { href: '/admin/staff', label: 'Staff', icon: Users, roles: ['super_admin'] },
      { href: '/admin/audit', label: 'Audit logs', icon: ScrollText, roles: ['super_admin'] },
      { href: '/admin/settings', label: 'Settings', icon: Settings, roles: ['super_admin'] },
    ],
  },
]

export function StaffShell({ staff, children }: { staff: StaffProfile; children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)

  async function signOut() {
    await createClient().auth.signOut()
    router.replace('/login')
    router.refresh()
  }

  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((i) => i.roles.includes(staff.role)) })).filter(
    (s) => s.items.length > 0,
  )

  const nav = (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
      {sections.map((s) => (
        <div key={s.section} className="flex flex-col gap-1">
          <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/60">{s.section}</p>
          {s.items.map((item) => {
            const active = item.href === pathname || (item.href !== '/admin' && pathname.startsWith(item.href))
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                )}
              >
                <item.icon className="size-4" />
                {item.label}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-muted">
      <aside
        className={cn(
          'no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-transform lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between px-5 py-5 text-sidebar-accent-foreground">
          <Logo />
          <button type="button" className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>
        {nav}
        <div className="flex items-center justify-between gap-2 border-t border-sidebar-border px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-sidebar-accent-foreground">{staff.full_name || staff.email}</p>
            <p className="text-xs">{ROLE_LABEL[staff.role]}</p>
          </div>
          <button
            type="button"
            onClick={signOut}
            aria-label="Sign out"
            className="rounded-lg p-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-secondary/50 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-3 border-b bg-background px-4 py-3 lg:px-8">
          <button type="button" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <MenuIcon className="size-5" />
          </button>
          <p className="hidden text-sm text-muted-foreground lg:block">
            Signed in as <span className="font-medium text-foreground">{ROLE_LABEL[staff.role]}</span>
          </p>
          <NotificationBell />
        </header>
        <main className="flex-1 px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  )
}
