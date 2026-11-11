/**
 * Load test: 25 virtual users for one minute against the public pages and
 * the health check. Run by the pipeline's performance stage against the CI
 * build, and by hand against staging:
 *
 *   k6 run -e BASE_URL=https://staging.myvow.online perf/load.k6.js
 *
 * Thresholds are the release gate: p95 under 300 ms for the health check and
 * under 1.5 s for server-rendered pages, and fewer than 0.5% failed requests.
 */
import http from 'k6/http'
import { check, sleep } from 'k6'

const BASE = __ENV.BASE_URL || 'http://localhost:3000'
const PAGES = ['/', '/about', '/programs', '/church', '/learn', '/blog', '/contact', '/register']

export const options = {
  scenarios: {
    browse: { executor: 'constant-vus', vus: 25, duration: '1m' },
  },
  thresholds: {
    http_req_failed: ['rate<0.005'],
    'http_req_duration{kind:health}': ['p(95)<300'],
    'http_req_duration{kind:page}': ['p(95)<1500'],
  },
}

export default function () {
  const health = http.get(`${BASE}/api/health`, { tags: { kind: 'health' } })
  check(health, { 'health 200': (r) => r.status === 200 })

  const path = PAGES[Math.floor(Math.random() * PAGES.length)]
  const page = http.get(`${BASE}${path}`, { tags: { kind: 'page' } })
  check(page, { 'page < 400': (r) => r.status < 400 })
  sleep(1)
}
