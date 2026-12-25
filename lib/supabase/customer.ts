import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'

let customerClient: SupabaseClient | undefined

// Dedicated browser client for customer phone OTP sessions (isolated from staff SSR cookies)
export function createCustomerClient() {
  if (!customerClient) {
    customerClient = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          storageKey: 'rf-customer-auth',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      },
    )
  }
  return customerClient
}
