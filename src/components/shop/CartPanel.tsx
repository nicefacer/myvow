'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useCart } from '@/hooks/use-cart'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatCurrency } from '@/lib/utils'
import { Minus, Plus, Trash2, ShoppingBag, ArrowLeft, Loader2, Gift } from 'lucide-react'

export function CartPanel({ basePath }: { basePath: string }) {
  const { items, updateQuantity, removeItem, clearCart, total, itemCount } = useCart()
  const [checkingOut, setCheckingOut] = useState(false)
  const [error, setError] = useState('')
  const [isGift, setIsGift] = useState(false)
  const [beneficiaryEmail, setBeneficiaryEmail] = useState('')

  const tax = total * 0.08
  const shipping = total > 50 ? 0 : 7.99
  const grandTotal = total + tax + shipping

  if (items.length === 0) {
    return (
      <div className="text-center py-16">
        <ShoppingBag className="h-16 w-16 mx-auto mb-4 text-gray-400" />
        <h2 className="text-2xl font-bold mb-2">Your cart is empty</h2>
        <p className="text-gray-500 mb-6">Browse the shop to find something you love.</p>
        <Link href={`${basePath}/shop`}><Button>Continue Shopping</Button></Link>
      </div>
    )
  }

  async function handleCheckout() {
    setError('')
    if (isGift && !beneficiaryEmail.trim()) {
      setError("Enter your friend's email to pay for their order.")
      return
    }
    setCheckingOut(true)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'shop',
          items: items.map((i) => ({ productId: i.productId, name: i.name, price: i.price, quantity: i.quantity })),
          ...(isGift ? { beneficiaryEmail: beneficiaryEmail.trim() } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        setError(data.error ?? 'Could not start checkout.')
        setCheckingOut(false)
        return
      }
      window.location.href = data.url
    } catch {
      setError('Something went wrong. Please try again.')
      setCheckingOut(false)
    }
  }

  return (
    <div className="space-y-6">
      <Link href={`${basePath}/shop`} className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-plum-800">
        <ArrowLeft className="h-4 w-4" /> Continue Shopping
      </Link>

      <h1 className="text-2xl font-bold text-mv-plum">Cart ({itemCount} items)</h1>

      {error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>
      )}

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          {items.map((item) => (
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
                  <Link href={`${basePath}/shop/${item.slug}`} className="font-semibold hover:text-plum-800">
                    {item.name}
                  </Link>
                  <p className="text-plum-800 font-bold mt-1">{formatCurrency(item.price)}</p>
                  <div className="flex items-center gap-3 mt-2">
                    <div className="flex items-center border rounded">
                      <button onClick={() => updateQuantity(item.productId, item.quantity - 1)} className="p-1 hover:bg-gray-100">
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="px-3 text-sm font-medium">{item.quantity}</span>
                      <button onClick={() => updateQuantity(item.productId, item.quantity + 1)} className="p-1 hover:bg-gray-100">
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <button onClick={() => removeItem(item.productId)} className="text-red-500 hover:text-red-700">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <p className="font-bold self-start">{formatCurrency(item.price * item.quantity)}</p>
              </CardContent>
            </Card>
          ))}
          <Button variant="outline" size="sm" onClick={clearCart}>Clear Cart</Button>
        </div>

        <div>
          <Card>
            <CardHeader><CardTitle>Order Summary</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between text-sm"><span>Subtotal</span><span>{formatCurrency(total)}</span></div>
              <div className="flex justify-between text-sm"><span>Tax (8%)</span><span>{formatCurrency(tax)}</span></div>
              <div className="flex justify-between text-sm">
                <span>Shipping</span><span>{shipping === 0 ? 'Free' : formatCurrency(shipping)}</span>
              </div>
              <div className="border-t pt-3 flex justify-between font-bold text-lg">
                <span>Total</span><span>{formatCurrency(grandTotal)}</span>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-600 pt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isGift}
                  onChange={(e) => setIsGift(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <Gift className="w-4 h-4" />
                Pay for a friend
              </label>
              {isGift && (
                <Input
                  type="email"
                  value={beneficiaryEmail}
                  onChange={(e) => setBeneficiaryEmail(e.target.value)}
                  placeholder="Friend's MyVow account email"
                />
              )}

              <Button className="w-full mt-4" size="lg" onClick={handleCheckout} disabled={checkingOut}>
                {checkingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : isGift ? 'Pay for your friend' : 'Proceed to Checkout'}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
