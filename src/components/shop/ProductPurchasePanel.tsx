'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useCart } from '@/hooks/use-cart'
import { ShoppingCart, Minus, Plus } from 'lucide-react'

/**
 * The quantity stepper and Add to Cart.
 *
 * The second client island on the product page. It takes the facts it needs as
 * props from the server component rather than fetching the product itself,
 * which is the whole point of the split: the name, price and description are
 * in the server HTML a crawler reads, and only the buying is interactive.
 *
 * `max` caps the stepper at available stock for a physical item. The old page
 * let the quantity climb past the inventory it had just printed on screen, and
 * the refusal came later, at checkout.
 */
export function ProductPurchasePanel({
  productId,
  name,
  slug,
  price,
  image,
  inStock,
  isPhysical,
  inventory,
}: {
  productId: string
  name: string
  slug: string
  price: number
  image?: string
  inStock: boolean
  isPhysical: boolean
  inventory: number
}) {
  const { addItem } = useCart()
  const [quantity, setQuantity] = useState(1)
  const [added, setAdded] = useState(false)

  const max = isPhysical ? Math.max(1, inventory) : 99

  function add() {
    for (let i = 0; i < quantity; i++) {
      addItem({ productId, name, slug, price, image })
    }
    setAdded(true)
  }

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <div className="flex items-center border rounded-lg">
          <button
            type="button"
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            disabled={quantity <= 1}
            aria-label="Decrease quantity"
            className="p-2 hover:bg-gray-100 disabled:opacity-40"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="px-4 py-2 font-medium" aria-live="polite">
            {quantity}
          </span>
          <button
            type="button"
            onClick={() => setQuantity((q) => Math.min(max, q + 1))}
            disabled={quantity >= max}
            aria-label="Increase quantity"
            className="p-2 hover:bg-gray-100 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <span className="text-sm text-gray-500">
          {!isPhysical ? 'Digital download' : inStock ? `${inventory} in stock` : 'Out of stock'}
        </span>
      </div>

      <Button className="w-full gap-2" size="lg" disabled={!inStock} onClick={add}>
        <ShoppingCart className="h-5 w-5" />
        {!inStock ? 'Out of stock' : added ? 'Added to cart' : 'Add to cart'}
      </Button>
    </div>
  )
}
