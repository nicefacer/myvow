import Link from 'next/link'
import { CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { noindexMetadata } from '@/lib/seo'

/**
 * The last step of a checkout. It means nothing to anyone who did not just
 * buy something.
 */
export const metadata = noindexMetadata('Order confirmed')

export default function OrderConfirmationPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="max-w-lg w-full text-center">
        <CardContent className="pt-10 pb-8 space-y-4">
          <CheckCircle className="h-16 w-16 text-green-500 mx-auto" />
          <h1 className="text-3xl font-bold font-serif">Order Confirmed!</h1>
          <p className="text-gray-600">
            Thank you for your purchase! Your order has been received and is being processed.
            A confirmation email has been sent to your email address.
          </p>
          <p className="text-sm text-gray-500">
            Every purchase supports families and marriages through MyVow ministry programs.
          </p>
          <div className="flex gap-3 justify-center pt-4">
            <Link href="/shop"><Button>Continue Shopping</Button></Link>
            <Link href="/account"><Button variant="outline">View Orders</Button></Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
