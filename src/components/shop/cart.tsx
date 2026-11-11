'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useCart } from '@/hooks/use-cart'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Minus, Plus, Trash2, Heart } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

export function Cart() {
  const { items, updateQuantity, removeItem, total } = useCart()
  const [promoCode, setPromoCode] = useState('')

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6 text-center py-12">
          <Heart className="w-12 h-12 text-gray-300 mx-auto mb-4" />
          <p className="text-gray-500">Your cart is empty</p>
          <Button variant="link" className="mt-2" asChild>
            <Link href="/shop">Continue Shopping</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  const subtotal = total

  return (
    <div className="grid lg:grid-cols-3 gap-6">
      {/* Cart Items */}
      <div className="lg:col-span-2 space-y-4">
        {items.map((item) => (
          <Card key={item.productId}>
            <CardContent className="p-4 flex gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- cart thumbnail from an arbitrary product URL */}
              <img
                src={item.image ?? '/placeholder.jpg'} 
                alt={item.name}
                className="w-20 h-20 rounded object-cover"
              />
              <div className="flex-1 min-w-0">
                <h4 className="font-medium truncate">{item.name}</h4>
                <div className="flex items-center gap-3 mt-2">
                  <div className="flex items-center border rounded">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                      disabled={item.quantity <= 1}
                    >
                      <Minus className="w-4 h-4" />
                    </Button>
                    <span className="w-8 text-center text-sm">{item.quantity}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                    >
                      <Plus className="w-4 h-4" />
                    </Button>
                  </div>
                  <span className="font-medium">{formatCurrency(item.price)}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto text-red-500 hover:text-red-700"
                    onClick={() => removeItem(item.productId)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Order Summary */}
      <Card className="lg:col-span-1 h-fit sticky top-24">
        <CardHeader>
          <CardTitle>Order Summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex justify-between text-sm">
            <span>Subtotal</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          
          <div className="flex justify-between text-sm">
            <span>Shipping</span>
            <span>Calculated at checkout</span>
          </div>
          
          <Separator />
          
          <div className="flex justify-between font-bold text-lg">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>
          
          <div className="space-y-3">
            <div className="flex gap-2">
              <Input aria-label="Promo code" 
                placeholder="Promo code" 
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value)}
              />
              <Button variant="outline">Apply</Button>
            </div>
            
            <Button className="w-full bg-plum-800 hover:bg-plum-900" size="lg">
              Proceed to Checkout
            </Button>
            
            <p className="text-xs text-center text-gray-500">
              Secure checkout powered by Stripe • All major cards accepted
            </p>
          </div>
        </CardContent>
        <CardFooter className="bg-gray-50 text-xs text-center text-gray-500">
          By purchasing, you support MyVow&rsquo;s mission to restore broken homes through faith.
        </CardFooter>
      </Card>
    </div>
  )
}