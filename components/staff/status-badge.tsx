import { STATUS_LABEL, type OrderStatus, type PaymentState } from '@/lib/types'
import { cn } from '@/lib/utils'

const STYLE: Record<OrderStatus, string> = {
  new: 'bg-primary text-primary-foreground',
  accepted: 'bg-secondary text-secondary-foreground',
  preparing: 'bg-accent text-accent-foreground',
  ready: 'bg-success text-success-foreground',
  dispatched: 'bg-primary/15 text-accent-foreground',
  completed: 'bg-muted text-muted-foreground',
  cancelled: 'bg-destructive/10 text-destructive',
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', STYLE[status])}>{STATUS_LABEL[status]}</span>
}

export function PaymentBadge({ status }: { status: PaymentState }) {
  return (
    <span
      className={cn(
        'rounded-full px-2.5 py-0.5 text-xs font-semibold',
        status === 'paid' ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive',
      )}
    >
      {status === 'paid' ? 'Paid' : 'Unpaid'}
    </span>
  )
}
