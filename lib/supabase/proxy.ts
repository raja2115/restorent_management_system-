import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { ROLE_HOME, type StaffRole } from '@/lib/types'

const ROUTE_ROLES: { prefix: string; roles: StaffRole[] }[] = [
  { prefix: '/admin', roles: ['super_admin'] },
  { prefix: '/kitchen', roles: ['kitchen', 'super_admin'] },
  { prefix: '/cashier', roles: ['cashier', 'super_admin'] },
  { prefix: '/waiter', roles: ['waiter', 'super_admin'] },
]

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  if (pathname.startsWith('/t/') || pathname.startsWith('/order/')) {
    return NextResponse.next({ request })
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: { secure: process.env.NODE_ENV === 'production' },
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const rule = ROUTE_ROLES.find((r) => request.nextUrl.pathname.startsWith(r.prefix))
  if (!rule) return supabaseResponse

  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, is_active')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile || !profile.is_active) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = '?error=no_access'
    return NextResponse.redirect(url)
  }

  const role = profile.role as StaffRole
  if (!rule.roles.includes(role)) {
    const url = request.nextUrl.clone()
    url.pathname = ROLE_HOME[role]
    url.search = ''
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
