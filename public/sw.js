/* MyVow minimal service worker: web-push display + click-through only.
 * No offline or caching logic. Payload is {title, message, url} (no PHI). */

self.addEventListener('install', function () {
  self.skipWaiting()
})

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', function (event) {
  var payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (e) {
    payload = {}
  }
  var title = typeof payload.title === 'string' && payload.title ? payload.title : 'MyVow'
  var options = {
    body: typeof payload.message === 'string' ? payload.message : '',
    data: { url: typeof payload.url === 'string' ? payload.url : '/' },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

// Same-origin only: a push payload must never send the user to another site.
function resolveSameOrigin(url) {
  try {
    var resolved = new URL(url, self.location.origin)
    if (resolved.origin === self.location.origin) return resolved.href
  } catch (e) {
    // fall through to the site root
  }
  return new URL('/', self.location.origin).href
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  var raw = event.notification.data && event.notification.data.url
  var target = resolveSameOrigin(typeof raw === 'string' ? raw : '/')
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i]
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          if ('navigate' in client) {
            return client.navigate(target).then(function (c) {
              return c ? c.focus() : undefined
            })
          }
          return client.focus()
        }
      }
      return self.clients.openWindow(target)
    })
  )
})
