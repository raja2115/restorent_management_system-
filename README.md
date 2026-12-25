# RestroFlow — Restaurant Management SaaS

End-to-end restaurant operating system built with **Next.js 16**, **Supabase** (Auth, Postgres, RLS, RPCs, Realtime), **Shadcn UI**, and optional **Razorpay** online payment verification.

## End-to-End Workflow
1. **Admin Setup (`/setup`, `/admin/tables`)**: Create restaurant + Super Admin, configure menu & dining tables, and generate permanent scannable QR codes (`/t/<qr_token>`).
2. **Customer QR Ordering (`/t/[token]`, `/order/[code]`)**: Guest scans table QR → filters Veg/categories → places order with idempotency key → receives unique Order ID (`RF...`) + private `customer_token` → tracks live order progress.
3. **Kitchen Display (`/kitchen`)**: Realtime order queue (`New → Accepted → Preparing → Ready`). Accepting an order atomically deducts recipe inventory.
4. **Waiter Floor Plan (`/waiter`)**: Live table occupancy (`Available` / `Occupied`), active table orders, and **Ready** orders serving workflow.
5. **Cashier Billing (`/cashier`)**: Search/scan Order ID, apply discount, view CGST/SGST breakdown, verify Cash/UPI/Card or reconcile Razorpay online payments, print receipt, and confirm collection.
6. **Table Release**: Once all orders in a table session are `completed` & `paid` (or `cancelled`), `close_session_if_done` automatically releases the table back to `Available`.

## Environment Variables
Copy `.env.example` to `.env.local` and configure your Supabase project credentials (and optional Razorpay keys).

## Development
```bash
npm install
npm run dev
```

## Database Migrations
`supabase/migrations/001_schema.sql` through `008_phone_loyalty_no_otp.sql` contain the full schema, RLS policies, triggers, and workflow RPCs. Do not rerun already-applied migrations on an existing database.
- Run `008_phone_loyalty_no_otp.sql` once in Supabase SQL Editor to enable OTP-free phone-grouped loyalty, required customer name & phone at checkout, duplicate-milestone prevention, and strict voucher ownership checks.

## Customer Phone OTP Setup
Enable **Phone** auth in **Supabase Dashboard → Authentication → Providers** and connect an SMS provider (e.g., Twilio, MessageBird, Vonage). Guests can always browse menus and order without signing in.

## Netlify Deployment
1. Connect the repository to Netlify (`netlify.toml` is preconfigured with `@netlify/plugin-nextjs` and scopes `SECRETS_SCAN_OMIT_KEYS` strictly to the three public `NEXT_PUBLIC_*` keys so secrets scanning stays enabled for `SUPABASE_SERVICE_ROLE_KEY` and Razorpay secrets).
2. Add environment variables from `.env.example` in Netlify Site Settings (set `NEXT_PUBLIC_APP_URL` to your HTTPS Netlify domain and `PAYMENT_MODE=cash_at_counter`). Mark `SUPABASE_SERVICE_ROLE_KEY` (and any Razorpay secret) as **Contains secret values**; leave `NEXT_PUBLIC_*` unmarked as secrets since Next.js inlines them into browser bundles by design.
3. Deploy and reprint table QR stickers from `/admin/tables` so printed QR codes encode the production domain.
