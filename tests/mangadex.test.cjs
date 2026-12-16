const test = require('node:test')
const assert = require('node:assert/strict')
const { stripTypeScriptTypes } = require('node:module')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')
const source = stripTypeScriptTypes(readFileSync('src/MangaDex/main.ts', 'utf8').replace('https://api.mohaisreal.com', 'https://gateway.example'))
const id = '11111111-2222-3333-4444-555555555555'
const provider = (fetch, preference) => vm.runInNewContext(`${source}\nnew Provider()`, { fetch, URL, $getUserPreference: preference })
const response = data => ({ ok: true, json: async () => data })
test('search and chapter lists retain MangaDex and scanlation group attribution', async () => {
  const p = provider(async url => response(url.includes('/feed?') ? { total: 1, data: [{ id, attributes: { chapter: '1', translatedLanguage: 'es' }, relationships: [{ type: 'scanlation_group', attributes: { name: 'Group' } }] }] } : { data: [{ id, attributes: { title: { en: 'Title' } } }] }))
  assert.equal((await p.search({ query: 'Title' }))[0].title, 'Title')
  const chapter = (await p.findChapters(id))[0]
  assert.equal(chapter.scanlator, 'Group')
  assert.equal(chapter.language, 'es')
})
test('chapter pages use the temporary MangaDex at-home URL', async () => {
  const p = provider(async () => response({ baseUrl: 'https://example.org', chapter: { hash: 'aabb', data: ['1-abc.jpg'] } }))
  const pages = await p.findChapterPages(id)
  assert.equal(pages[0].url, 'https://example.org/data/aabb/1-abc.jpg')
  assert.equal(pages[0].headers.Referer, 'https://mangadex.org/')
  await assert.rejects(p.findChapterPages('../secret'), /inválido/)
})
test('gateway preference overrides the default and rejects malformed values', async () => {
  const calls = []
  const fetch = async url => { calls.push(url); return response({ data: [] }) }
  await provider(fetch, () => 'https://other.example/proxy/').search({ query: 'Title' })
  assert.ok(calls[0].startsWith('https://other.example/proxy/v1/mangadex/'))
  await provider(fetch, () => '').search({ query: 'Title' })
  assert.ok(calls[1].startsWith('https://gateway.example/v1/mangadex/'))
  await assert.rejects(provider(fetch, () => 'https://user:pass@example.com/').search({ query: 'Title' }), /sin credenciales/)
})
test('chapter pagination requests 500 at a time and returns every page in order', async () => {
  const calls = []
  const p = provider(async url => {
    calls.push(url)
    const offset = Number(new URL(url).searchParams.get('offset'))
    const count = offset === 0 ? 500 : 1
    return response({ total: 501, data: Array.from({ length: count }, (_, n) => ({ id: `${offset + n}`, attributes: { chapter: `${offset + n}` }, relationships: [] })) })
  })
  const chapters = await p.findChapters(id)
  assert.equal(chapters.length, 501)
  assert.equal(chapters[500].chapter, '500')
  assert.equal(calls.length, 2)
  assert.ok(calls[0].includes('limit=500&offset=0'))
  assert.ok(calls[1].includes('limit=500&offset=500'))
})
test('older gateways fall back to 100 chapters per request', async () => {
  const calls = []
  const p = provider(async url => {
    calls.push(url)
    if (url.includes('limit=500')) return { ok: false, status: 400 }
    return response({ total: 1, data: [{ id, attributes: { chapter: '1' }, relationships: [] }] })
  })
  assert.equal((await p.findChapters(id)).length, 1)
  assert.ok(calls[1].includes('limit=100&offset=0'))
})
