'use client'

import { useState } from 'react'
import { DataTable } from '@/components/ui/data-table'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger 
} from '@/components/ui/dialog'
import ProductForm from '@/components/admin/product-form'
import { Plus, Search, Filter, MoreHorizontal } from 'lucide-react'
import { 
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu'
import { useProducts } from '@/hooks/use-products'
import { formatCurrency } from '@/lib/utils'

const columns = [
  {
    accessorKey: "image",
    header: "",
    cell: ({ row }: any) => (
      // eslint-disable-next-line @next/next/no-img-element -- 48px table thumbnail from an arbitrary product URL
      <img
        src={row.original.images?.[0] || '/placeholder-product.jpg'} 
        alt={row.original.name}
        className="w-12 h-12 rounded object-cover"
      />
    ),
  },
  {
    accessorKey: "name",
    header: "Product",
    cell: ({ row }: any) => (
      <div>
        <div className="font-medium">{row.original.name}</div>
        <div className="text-sm text-gray-500">{row.original.sku}</div>
      </div>
    ),
  },
  {
    accessorKey: "category",
    header: "Category",
  },
  {
    accessorKey: "price",
    header: "Price",
    cell: ({ row }: any) => formatCurrency(row.original.price),
  },
  {
    accessorKey: "inventory",
    header: "Stock",
    cell: ({ row }: any) => (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${
        row.original.inventory > 10 ? 'bg-green-100 text-green-800' :
        row.original.inventory > 0 ? 'bg-rose-100 text-plum-900' :
        'bg-red-100 text-red-800'
      }`}>
        {row.original.inventory} {row.original.inventory === 1 ? 'left' : 'in stock'}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }: any) => (
      <span className={`capitalize px-2 py-1 rounded-full text-xs ${
        row.original.status === 'published' ? 'bg-blue-100 text-blue-800' :
        row.original.status === 'draft' ? 'bg-gray-100 text-gray-800' :
        'bg-red-100 text-red-800'
      }`}>
        {row.original.status}
      </span>
    ),
  },
  {
    id: "actions",
    header: "",
    cell: ({ row }: any) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm">
            <MoreHorizontal className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem>Edit</DropdownMenuItem>
          <DropdownMenuItem>View Analytics</DropdownMenuItem>
          <DropdownMenuItem className="text-red-600">Archive</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
]

export default function ProductsPage() {
  const { products, loading, refetch } = useProducts()
  const [searchQuery, setSearchQuery] = useState('')
  const [isDialogOpen, setIsDialogOpen] = useState(false)

  const filteredProducts = products?.filter(p => 
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.category.toLowerCase().includes(searchQuery.toLowerCase())
  ) || []

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Products</h1>
          <p className="text-gray-500">Manage your ministry resources and merchandise</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="w-4 h-4 mr-2" />
              Add Product
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Add New Product</DialogTitle>
            </DialogHeader>
            <ProductForm 
              onSubmit={async () => {
                await refetch()
                setIsDialogOpen(false)
              }}
              onCancel={() => setIsDialogOpen(false)}
            />
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search products..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Button variant="outline" size="icon">
          <Filter className="w-4 h-4" />
        </Button>
      </div>

      <DataTable 
        columns={columns} 
        data={filteredProducts} 
        loading={loading}
        emptyState={{
          title: "No products found",
          description: "Add your first product to start selling ministry resources",
          action: {
            label: "Add Product",
            onClick: () => setIsDialogOpen(true)
          }
        }}
      />
    </div>
  )
}