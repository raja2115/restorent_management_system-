'use client'

import { SimpleCrudPage } from '@/components/admin/simple-crud'

export default function AdminCategoriesPage() {
  return (
    <SimpleCrudPage
      title="Categories"
      description="Organize dishes into menu sections."
      table="categories"
      select="id, name, sort_order, is_active"
      orderBy="sort_order"
      fields={[
        { key: 'name', label: 'Name', type: 'text', required: true },
        { key: 'sort_order', label: 'Sort order', type: 'number', defaultValue: 0 },
        { key: 'is_active', label: 'Active', type: 'boolean', defaultValue: true },
      ]}
    />
  )
}
