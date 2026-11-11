'use client'

import { useState } from 'react'
import Image from 'next/image'
import { ShoppingCart } from 'lucide-react'

/**
 * The product image and its thumbnail strip.
 *
 * A client island on an otherwise server-rendered page: picking a thumbnail is
 * the only thing here that needs state. The images arrive already decoded from
 * the `images` JSON column (see lib/shop/public-product.ts) -- the page this
 * replaced indexed the raw JSON string, so it rendered `<Image src="[">` and a
 * thumbnail button for every character of the JSON.
 *
 * The main image is `priority` because it is the largest thing above the fold
 * and therefore the page's Largest Contentful Paint. Thumbnails are lazy.
 */
export function ProductGallery({ images, name }: { images: string[]; name: string }) {
  const [selected, setSelected] = useState(0)
  const current = images[selected] ?? images[0]

  return (
    <div>
      <div className="aspect-square bg-gray-100 rounded-lg overflow-hidden relative">
        {current ? (
          <Image src={current} alt={name} fill priority className="object-cover" />
        ) : (
          <div className="flex items-center justify-center h-full text-gray-500">
            <ShoppingCart className="h-20 w-20" />
          </div>
        )}
      </div>

      {images.length > 1 && (
        <div className="flex gap-2 mt-4 flex-wrap">
          {images.map((img, i) => (
            <button
              key={img}
              type="button"
              onClick={() => setSelected(i)}
              aria-label={`Show image ${i + 1} of ${images.length}`}
              aria-current={i === selected}
              className={`w-16 h-16 rounded border-2 overflow-hidden ${
                i === selected ? 'border-plum-800' : 'border-gray-200'
              }`}
            >
              {/* Decorative: the button's aria-label already names it. */}
              <Image src={img} alt="" width={64} height={64} className="object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
