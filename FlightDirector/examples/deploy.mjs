// Copy to data/hooks/PROJECT_ID/deploy.mjs for a release endpoint that
// accepts a ZIP as the request body. Configure both variables on the server.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
const { FD_RELEASE_URL, FD_RELEASE_TOKEN } = process.env
if (!FD_RELEASE_URL || !FD_RELEASE_TOKEN)
  throw Error('Missing release URL or token')
const url = new URL(FD_RELEASE_URL)
if (url.protocol !== 'https:') throw Error('Use HTTPS')
const body = fs.readFileSync(0)
const response = await fetch(url, {
  method: 'POST',
  redirect: 'error',
  headers: {
    'Content-Type': 'application/zip',
    Authorization: 'Bearer ' + FD_RELEASE_TOKEN,
    'Idempotency-Key': createHash('sha256').update(body).digest('hex'),
  },
  body,
  signal: AbortSignal.timeout(120000),
})
if (!response.ok)
  throw Error('Release endpoint returned HTTP ' + response.status)
