import Link from 'next/link'
import { AuthFrame } from '@/components/auth/auth-frame'
import { SetupForm } from '@/components/auth/setup-form'
import { isSetupComplete } from '@/app/setup/actions'

export const dynamic = 'force-dynamic'

export default async function SetupPage() {
  if (await isSetupComplete()) {
    return (
      <AuthFrame title="Setup complete" subtitle="A Super Admin already exists for this installation.">
        <Link href="/login" className="rounded-lg bg-primary px-4 py-2 text-center font-semibold text-primary-foreground">
          Go to staff login
        </Link>
      </AuthFrame>
    )
  }
  return (
    <AuthFrame title="Set up your restaurant" subtitle="Create the restaurant and the first Super Admin account.">
      <SetupForm />
    </AuthFrame>
  )
}
