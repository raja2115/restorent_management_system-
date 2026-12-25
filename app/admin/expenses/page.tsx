'use client'

import { SimpleCrudPage } from '@/components/admin/simple-crud'

export default function AdminExpensesPage() {
  return (
    <SimpleCrudPage
      title="Expenses"
      description="Log rent, utilities, salaries and operating costs."
      table="expenses"
      select="id, category, amount, description, spent_on"
      orderBy="spent_on"
      fields={[
        { key: 'category', label: 'Category', type: 'text', required: true },
        { key: 'amount', label: 'Amount (INR)', type: 'number', required: true },
        { key: 'description', label: 'Description', type: 'text' },
        { key: 'spent_on', label: 'Date', type: 'date', required: true, defaultValue: new Date().toISOString().slice(0, 10) },
      ]}
    />
  )
}
