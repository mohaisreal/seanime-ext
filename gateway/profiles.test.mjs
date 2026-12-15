import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveProfile } from './profiles.mjs'
const query = s => new URLSearchParams(s)
test('only explicit routes and parameters are admitted', () => {
  assert.equal(resolveProfile('mangadex', '/manga', query('title=one&limit=25')).origin, 'https://api.mangadex.org')
  assert.equal(resolveProfile('mangadex', '/manga', query('url=http://127.0.0.1')), null)
  assert.equal(resolveProfile('mangadex', '//127.0.0.1/', query('')), null)
  assert.equal(resolveProfile('mangadex', '/manga', query('limit=1000')), null)
  assert.equal(resolveProfile('animejara', '/catalogo/', query('q=test')).format, 'html')
  assert.equal(resolveProfile('animejara', '/admin/', query('')), null)
  assert.equal(resolveProfile('animejara', '/anime/name/', query('q=test')), null)
})
