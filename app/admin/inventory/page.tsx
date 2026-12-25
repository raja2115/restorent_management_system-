'use client'

import { SimpleCrudPage } from '@/components/admin/simple-crud'

export default function AdminInventoryPage() {
  return (
    <SimpleCrudPage
      title="Inventory"
      description="Track raw ingredients and low-stock thresholds."
      table="inventory_items"
      select="id, name, unit, quantity, low_stock_threshold, cost_per_unit"
      orderBy="name"
      fields={[
        { key: 'name', label: 'Ingredient', type: 'text', required: true },
        { key: 'unit', label: 'Unit', type: 'text', required: true, defaultValue: 'kg' },
        { key: 'quantity', label: 'Stock qty', type: 'number', defaultValue: 0 },
        { key: 'low_stock_threshold', label: 'Low alert at', type: 'number', defaultValue: 5 },
        { key: 'cost_per_unit', label: 'Cost/unit (INR)', type: 'number', defaultValue: 0 },
      ]}
    />
  )
}
