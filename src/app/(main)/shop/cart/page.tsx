'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useCart } from '@/hooks/use-cart'
import { ShopOrderSummary } from '@/components/shop/ShopOrderSummary'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatCurrency } from '@/lib/utils'
import { Minus, Plus, Trash2, ShoppingBag, ArrowLeft } from 'lucide-react'

export default function CartPage() {
  const { items, updateQuantity, removeItem, clearCart, itemCount } = useCart()
  // Checkout waits for a server price: the summary is what will be charged.
  const [priced, setPriced] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checkingOut, setCheckingOut] = useState(false)

  if (items.length === 0) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <ShoppingBag className="h-16 w-16 mx-auto mb-4 text-gray-400" />
        <h2 className="text-2xl font-bold mb-2">Your cart is empty</h2>
        <p className="text-gray-500 mb-6">Browse our shop to find something you love!</p>
        <Link href="/shop"><Button>Continue Shopping</Button></Link>
      </div>
    )
  }

  async function handleCheckout() {
    setError(null)
    setCheckingOut(true)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'shop',
          // Ids and quantities only: the server prices the order.
          items: items.map(i => ({ productId: i.productId, quantity: i.quantity })),
          successPath: '/shop/confirmation',
          cancelPath: '/shop/cart',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.url) {
        window.location.href = data.url
        return
      }
      // A refusal (sign in for digital goods, an item no longer available) is shown.
      setError(data.error ?? 'Checkout could not start. Please try again.')
    } catch {
      setError('Checkout could not start. Please check your connection.')
    } finally {
      setCheckingOut(false)
    }
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <Link href="/shop" className="inline-flex items-center gap-2 text-gray-600 hover:text-plum-800 mb-6">
        <ArrowLeft className="h-4 w-4" /> Continue Shopping
      </Link>

      <h1 className="text-3xl font-bold font-serif mb-8">Shopping Cart ({itemCount} items)</h1>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          {items.map(item => (
            <Card key={item.productId}>
              <CardContent className="flex gap-4 p-4">
                <div className="w-24 h-24 bg-gray-100 rounded-lg overflow-hidden relative flex-shrink-0">
                  {item.image ? (
                    <Image src={item.image} alt={item.name} fill className="object-cover" />
                  ) : (
                    <div className="flex items-center justify-center h-full text-gray-400">
                      <ShoppingBag className="h-8 w-8" />
                    </div>
                  )}
                </div>
                <div className="flex-1">
                  <Link href={`/shop/${item.slug}`} className="font-semibold hover:text-plum-800">{item.name}</Link>
                  <p className="text-plum-800 font-bold mt-1">{formatCurrency(item.price)}</p>
                  <div className="flex items-center gap-3 mt-2">
                    <div className="flex items-center border rounded">
                      <button onClick={() => updateQuantity(item.productId, item.quantity - 1)} className="p-1 hover:bg-gray-100"><Minus className="h-3 w-3" /></button>
                      <span className="px-3 text-sm font-medium">{item.quantity}</span>
                      <button onClick={() => updateQuantity(item.productId, item.quantity + 1)} className="p-1 hover:bg-gray-100"><Plus className="h-3 w-3" /></button>
                    </div>
                    <button onClick={() => removeItem(item.productId)} className="text-red-500 hover:text-red-700">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-bold">{formatCurrency(item.price * item.quantity)}</p>
                </div>
              </CardContent>
            </Card>
          ))}
          <Button variant="outline" size="sm" onClick={clearCart}>Clear Cart</Button>
        </div>

        <div>
          <Card>
            <CardHeader>
              <CardTitle>Order Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <ShopOrderSummary items={items} onQuote={(q) => setPriced(q.ok)} />
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              <Button className="w-full mt-4" size="lg" onClick={handleCheckout} disabled={!priced || checkingOut}>
                {checkingOut ? 'Opening checkout' : 'Proceed to Checkout'}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
