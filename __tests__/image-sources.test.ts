/**
 * @jest-environment node
 */

/**
 * The CSP img-src list and the check that a saved image address is on it
 * (src/lib/security/image-sources.ts). What a coach can save must be exactly
 * what a visitor's browser will load.
 */
jest.mock('@/lib/company', () => ({ COMPANY: { siteHostname: 'www.myvow.online' } }))

import { imgSrcHostList, isLoadableImageUrl, ownSubdomainWildcard } from '@/lib/security/image-sources'

const env = { OBJECT_STORE_BUCKET: 'myvow-media', OBJECT_STORE_REGION: 'us-east-1' } as unknown as NodeJS.ProcessEnv

describe('img-src hosts', () => {
  it('derives the own-subdomain wildcard from the site host, never for localhost', () => {
    expect(ownSubdomainWildcard('www.myvow.online')).toBe('https://*.myvow.online')
    expect(ownSubdomainWildcard('localhost')).toBeNull()
  })

  it('lists own subdomains, Unsplash and the storage origin', () => {
    expect(imgSrcHostList(env)).toEqual([
      'https://*.myvow.online',
      'https://images.unsplash.com',
      'https://myvow-media.s3.us-east-1.amazonaws.com',
    ])
  })
})

describe('isLoadableImageUrl', () => {
  it.each([
    '/api/media/objects/0f8fad5b-d9cb-469f-a165-70867728950e',
    'https://images.unsplash.com/photo-1.jpg',
    'https://coach.myvow.online/a.jpg',
    'https://myvow-media.s3.us-east-1.amazonaws.com/x.jpg',
  ])('loads %s', (url) => {
    expect(isLoadableImageUrl(url, env)).toBe(true)
  })

  it.each([
    'https://cdn.example.test/a.jpg',
    'http://images.unsplash.com/photo-1.jpg',
    'https://images.unsplash.com.evil.test/a.jpg',
    'https://myvow.online.evil.test/a.jpg',
    'https://evilmyvow.online/a.jpg',
    'https://user:pw@images.unsplash.com/a.jpg',
    '/api/media/objects/not-a-uuid',
    '/local/a.jpg',
    'photo.jpg',
  ])('blocks %s', (url) => {
    expect(isLoadableImageUrl(url, env)).toBe(false)
  })
})
