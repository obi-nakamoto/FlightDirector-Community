// Example for static websites. Reads an archive without executing generated code.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import zip from '../../../zip.cjs'
const files = zip.unzipSync(fs.readFileSync(0))
assert.ok(files['index.html'], 'Missing index.html')
const html = Buffer.from(files['index.html']).toString('utf8')
assert.match(html, /<title>[^<]+<\/title>/i, 'Missing page title')
assert.match(html, /<main[ >]/i, 'Missing main content')
