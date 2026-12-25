import Link from 'next/link'
import { Logo } from '@/components/logo'

export function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-secondary px-4 py-10">
      <Link href="/" className="text-secondary-foreground">
        <Logo />
      </Link>
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-2xl bg-card p-6 shadow-xl">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  )
}
