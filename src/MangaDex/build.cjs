const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const value = process.env.GATEWAY_URL
if (!value) throw new Error('Set GATEWAY_URL to the public HTTPS address of your gateway')
const url = new URL(value)
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('GATEWAY_URL must be an HTTPS URL without credentials, query or fragment')
const base = url.href.replace(/\/$/, '')
const manifest = JSON.parse(readFileSync(join(__dirname, 'manifest.json'), 'utf8'))
delete manifest.payloadURI
manifest.payload = readFileSync(join(__dirname, 'main.ts'), 'utf8').replace('https://GATEWAY_URL_REQUIRED', base)
const output = join(__dirname, 'mangadex.json')
writeFileSync(output, JSON.stringify(manifest, null, 2) + '\n')
console.log(output)
