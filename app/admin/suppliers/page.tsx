'use client'

import { SimpleCrudPage } from '@/components/admin/simple-crud'

export default function AdminSuppliersPage() {
  return (
    <SimpleCrudPage
      title="Suppliers"
      description="Vendors for kitchen stock purchases."
      table="suppliers"
      select="id, name, phone, email, address"
      orderBy="name"
      fields={[
        { key: 'name', label: 'Supplier name', type: 'text', required: true },
        { key: 'phone', label: 'Phone', type: 'text' },
        { key: 'email', label: 'Email', type: 'text' },
        { key: 'address', label: 'Address', type: 'text' },
      ]}
    />
  )
}
