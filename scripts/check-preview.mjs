import { strict as assert } from 'node:assert'

// A static file server can return a successful HTTP status for a directory listing.
const url = process.argv[2] || 'http://127.0.0.1:3000/'
const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
assert.equal(response.status, 200, 'The dashboard did not load.')
const html = await response.text()
assert.doesNotMatch(html, /<title>Directory listing for /i, 'The server is listing project files. Start Next.js from the project root.')
assert.match(html, /<title>Trade\.2026 Performance Report<\/title>/i, 'Unexpected page title.')
assert.match(html, /<script[^>]+src="[^"]*\/_next\/static\/[^"]+\.js/, 'Missing Next.js application scripts.')
console.log('Trade.2026 dashboard HTML and Next.js script references found.')
