import Link from 'next/link'
import Image from 'next/image'
import { ChefHat, QrCode, Receipt, LayoutDashboard } from 'lucide-react'
import { Logo } from '@/components/logo'

const FEATURES = [
  { icon: QrCode, title: 'QR table ordering', body: 'Guests scan a permanent table QR, browse the menu and order without waiting.' },
  { icon: ChefHat, title: 'Live kitchen display', body: 'Orders land instantly. Accept, prepare, mark ready and dispatch.' },
  { icon: Receipt, title: 'GST billing', body: 'Verified Cash and GPay counter payments with printable GST receipts.' },
  { icon: LayoutDashboard, title: 'Owner control', body: 'Menu, tables, staff, inventory, expenses, reports and audit logs.' },
]

export default function HomePage() {
  return (
    <main className="min-h-screen bg-secondary text-secondary-foreground">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6">
        <Logo />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/login?role=kitchen"
            className="rounded-lg border border-sidebar-border px-3.5 py-2 text-sm font-semibold hover:bg-sidebar-accent"
          >
            Kitchen Login
          </Link>
          <Link
            href="/login"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Admin/Staff Login
          </Link>
        </div>
      </header>
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-16 pt-8 md:grid-cols-2 md:pt-16">
        <div className="flex flex-col gap-6">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">Restaurant operating system</p>
          <h1 className="text-balance text-4xl font-bold leading-tight md:text-5xl">
            From table scan to plate collected, in one flow.
          </h1>
          <p className="text-pretty leading-relaxed text-sidebar-foreground">
            RestroFlow connects your guests, kitchen, cashier and floor staff in real time. Every order has a unique ID,
            every payment is verified, and every table closes only when the bill is settled.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/login" className="rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground hover:bg-primary/90">
              Admin/Staff Login
            </Link>
            <Link
              href="/login?role=kitchen"
              className="rounded-lg border border-sidebar-border bg-sidebar-accent/50 px-5 py-3 font-semibold hover:bg-sidebar-accent"
            >
              Kitchen Login
            </Link>
            <Link href="/setup" className="rounded-lg border border-sidebar-border px-5 py-3 font-semibold hover:bg-sidebar-accent">
              First-time Setup
            </Link>
          </div>
        </div>
        <div className="relative aspect-square overflow-hidden rounded-3xl">
          <Image src="/menu/chicken-biryani.png" alt="Chicken biryani served in a brass handi" fill className="object-cover" priority />
        </div>
      </section>
      <section className="bg-background text-foreground">
        <div className="mx-auto grid max-w-6xl gap-6 px-6 py-16 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="flex flex-col gap-3">
              <f.icon className="size-6 text-primary" aria-hidden />
              <h2 className="font-semibold">{f.title}</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}
