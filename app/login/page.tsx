import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getStaff, ROLE_HOME } from '@/lib/auth'
import { LoginForm } from '@/components/auth/login-form'
import { AuthFrame } from '@/components/auth/auth-frame'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; role?: string }> }) {
  const staff = await getStaff()
  if (staff) redirect(ROLE_HOME[staff.role])
  const { error, role } = await searchParams
  const isKitchen = role === 'kitchen'
  return (
    <AuthFrame
      title={isKitchen ? 'Kitchen sign in' : 'Admin & Staff sign in'}
      subtitle={isKitchen ? 'Only kitchen accounts can sign in here.' : 'Admin, cashier and waiter accounts.'}
    >
      {error === 'no_access' && (
        <p role="alert" className="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
          Your account has no active staff role. Ask the restaurant admin for access.
        </p>
      )}
      <LoginForm mode={isKitchen ? 'kitchen' : 'staff'} />
      <p className="text-center text-xs text-muted-foreground">
        {isKitchen ? (
          <Link href="/login" className="font-medium text-primary hover:underline">
            Admin / Cashier / Waiter? Go to Staff Login
          </Link>
        ) : (
          <Link href="/login?role=kitchen" className="font-medium text-primary hover:underline">
            Kitchen staff? Go to Kitchen Login
          </Link>
        )}
      </p>
    </AuthFrame>
  )
}
