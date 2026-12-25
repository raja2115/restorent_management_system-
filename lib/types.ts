export type StaffRole = 'super_admin' | 'kitchen' | 'cashier' | 'waiter'
export type OrderStatus = 'new' | 'accepted' | 'preparing' | 'ready' | 'dispatched' | 'completed' | 'cancelled'
export type PaymentState = 'unpaid' | 'paid'
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'online'

export const ROLE_HOME: Record<StaffRole, string> = {
  super_admin: '/admin',
  kitchen: '/kitchen',
  cashier: '/cashier',
  waiter: '/waiter',
}

export type DiningTable = {
  id: string
  restaurant_id: string
  label: string
  seats: number
  qr_token: string
  pos_x: number
  pos_y: number
  status: 'free' | 'occupied'
  is_active: boolean
  created_at: string
}

export type Payment = {
  id: string
  restaurant_id: string
  order_id: string
  method: PaymentMethod
  amount: number
  amount_tendered?: number | null
  change_given?: number | null
  status: 'pending' | 'verified' | 'failed'
  reference: string | null
  provider_order_id: string | null
  provider_payment_id: string | null
  verified_by: string | null
  verified_at: string | null
  created_at: string
}

export type TableSession = {
  id: string
  restaurant_id: string
  table_id: string
  status: 'open' | 'closed'
  opened_at: string
  closed_at: string | null
}

export type StaffProfile = {
  id: string
  restaurant_id: string
  full_name: string | null
  email: string | null
  role: StaffRole
  is_active: boolean
}

export type OrderItem = {
  id: string
  name: string
  quantity: number
  unit_price: number
  line_total: number
  instructions: string | null
}

export type Order = {
  id: string
  order_code: string
  status: OrderStatus
  payment_status: PaymentState
  subtotal: number
  discount: number
  voucher_discount?: number
  gst_rate: number
  tax: number
  total: number
  customer_name: string | null
  notes: string | null
  created_at: string
  updated_at: string
  collected_at: string | null
  table_id: string | null
  session_id: string | null
  dining_tables: { label: string } | null
  order_items: OrderItem[]
}

export const ORDER_SELECT =
  'id, order_code, status, payment_status, subtotal, discount, gst_rate, tax, total, customer_name, notes, created_at, updated_at, collected_at, table_id, session_id, dining_tables(label), order_items(id, name, quantity, unit_price, line_total, instructions)'

export type CustomerProfile = {
  id: string
  phone: string | null
  full_name: string | null
  lifetime_completed_orders: number
}

export type CustomerOrderSummary = {
  id: string
  order_code: string
  customer_token: string
  table_label: string | null
  restaurant_name: string | null
  status: OrderStatus
  payment_status: PaymentState
  total: number
  voucher_discount: number
  created_at: string
}

export type LoyaltyMilestoneStatus = 'pending_review' | 'approved' | 'rejected' | 'voucher_issued'

export type CustomerLoyaltyAccount = {
  id: string
  restaurant_id: string
  phone_normalized: string
  display_name: string | null
  lifetime_completed_orders: number
  updated_at: string
}

export type LoyaltyMilestone = {
  id: string
  restaurant_id?: string
  customer_id?: string | null
  loyalty_account_id?: string | null
  customer_phone?: string | null
  customer_name?: string | null
  milestone_number: number
  status: LoyaltyMilestoneStatus
  review_note?: string | null
  created_at: string
}

export type LoyaltyVoucherStatus = 'draft' | 'active' | 'redeemed' | 'revoked' | 'expired'

export type LoyaltyVoucher = {
  id: string
  restaurant_id?: string
  customer_id?: string | null
  loyalty_account_id?: string | null
  customer_phone?: string | null
  milestone_id?: string | null
  code: string
  discount_amount: number
  min_order_amount: number
  status: LoyaltyVoucherStatus
  expires_at: string | null
  redeemed_at: string | null
  created_at?: string
}

export type CustomerDashboard = {
  profile: CustomerProfile | null
  orders: CustomerOrderSummary[]
  milestones: LoyaltyMilestone[]
  vouchers: LoyaltyVoucher[]
}

export type KitchenOrderItem = {
  id: string
  name: string
  quantity: number
  instructions: string | null
}

export type KitchenOrder = {
  id: string
  order_code: string
  status: OrderStatus
  customer_name: string | null
  notes: string | null
  created_at: string
  updated_at: string
  table_id: string | null
  dining_tables: { label: string } | null
  order_items: KitchenOrderItem[]
}

export const KITCHEN_ORDER_SELECT =
  'id, order_code, status, customer_name, notes, created_at, updated_at, table_id, dining_tables(label), order_items(id, name, quantity, instructions)'

export const ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: 'Super Admin',
  kitchen: 'Kitchen',
  cashier: 'Cashier',
  waiter: 'Waiter',
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: 'New',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready',
  dispatched: 'Dispatched',
  completed: 'Completed',
  cancelled: 'Cancelled',
}
