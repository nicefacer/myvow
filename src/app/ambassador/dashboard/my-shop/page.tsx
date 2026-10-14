import { redirect } from 'next/navigation'

/** My Shop is now one hub at /shop (browse, purchases, sell); old links land on its Sell tab. */
export default function MyShopRedirect() {
  redirect('/ambassador/dashboard/shop?tab=sell')
}
