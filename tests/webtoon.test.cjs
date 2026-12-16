const test = require('node:test')
const assert = require('node:assert/strict')
const { stripTypeScriptTypes } = require('node:module')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')
const code = stripTypeScriptTypes(readFileSync('src/Webtoon/main.ts', 'utf8'))
const provider = (fetch, pref = () => 'https://proxy.example', URLType = URL) => vm.runInNewContext(`${code}\nnew Provider()`, { fetch, URL: URLType, $getUserPreference: pref })
const ok = content => ({ ok: true, json: async () => ({ content, upstreamStatus: 200 }) })
const list = 'https://www.webtoons.com/en/fantasy/tower-of-god/list?title_no=95'
const viewer = n => `https://www.webtoons.com/en/fantasy/tower-of-god/ep-${n}/viewer?title_no=95&episode_no=${n}`
const card = `<a class="link _card_item" href="${list}"><img src="https://webtoon-phinf.pstatic.net/a.jpg"><strong class="title">Tower &amp; God</strong></a>`
const chapter = n => `<a href="${viewer(n).replace('&', '&amp;')}" class="detail_list_link"><span class="subj"><span>Episode ${n}</span></span><span class="tx">#${n}</span></a>`
test('search combines Spanish and English, honors gateway settings, and keeps only series links', async () => {
  const calls = []
  const p = provider(async url => { calls.push(url); return ok(url.includes('/en/search') ? card : '') })
  const results = await p.search({ query: 'Tower & God' })
  assert.equal(results.length, 1)
  assert.equal(results[0].title, 'Tower & God [EN]')
  assert.equal(results[0].id, list)
  assert.ok(calls.every(url => url.startsWith('https://proxy.example/v1/webtoon/')))
})
test('chapter pagination preserves order and rejects pages that do not advance', async () => {
  const p = provider(async url => ok(url.includes('page=2') ? chapter(1) : `${chapter(2)}<a href="?title_no=95&amp;page=2">2</a>`))
  const result = await p.findChapters(list)
  assert.deepEqual(Array.from(result, x => x.chapter), ['1', '2'])
  assert.equal(result[0].language, 'en')
  const bad = provider(async () => ok(`${chapter(2)}<a href="?title_no=95&amp;page=2">2</a>`))
  await assert.rejects(bad.findChapters(list), /paginación no avanza/)
})
test('images use only reader images, preserve referer, and fail clearly for locked episodes', async () => {
  const html = `<img class="_thumbnailImages" data-url="https://webtoon-phinf.pstatic.net/thumb.jpg"><img class="_images" data-url="https://webtoon-phinf.pstatic.net/page.jpg"><img class="_images" data-url="https://evil.example/x.jpg">`
  const p = provider(async () => ok(html))
  const pages = await p.findChapterPages(viewer(1))
  assert.equal(pages.length, 1)
  assert.equal(pages[0].headers.Referer, viewer(1))
  await assert.rejects(provider(async () => ok('no public pages')).findChapterPages(viewer(1)), /no está disponible públicamente/)
  await assert.rejects(p.findChapterPages('http://127.0.0.1/en/fantasy/test/ep/viewer?title_no=1&episode_no=1'), /inválido/)
})
test('one-language setting performs only one search', async () => {
  const calls = []
  const p = provider(async url => { calls.push(url); return ok('') }, key => key === 'searchLanguage' ? 'es' : 'https://proxy.example')
  await p.search({ query: 'algo' })
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('/es/search?'))
})
test('repairs previously cached double-question-mark chapter IDs', async () => {
  const calls = []
  const p = provider(async url => { calls.push(url); return ok('<img class="_images" data-url="https://webtoon-phinf.pstatic.net/page.jpg">') })
  const pages = await p.findChapterPages(viewer(1).replace('/viewer?', '/viewer??'))
  assert.ok(calls[0].includes('/viewer?title_no=95&episode_no=1'))
  assert.ok(!calls[0].includes('??'))
  assert.equal(pages[0].headers.Referer, viewer(1))
})
test('chapter IDs do not depend on URL.search setter behavior in Goja', async () => {
  class GojaStyleURL extends URL {
    set search(value) { super.search = value.startsWith('?') ? `?${value}` : value }
    get search() { return super.search }
  }
  const p = provider(async () => ok(chapter(1)), undefined, GojaStyleURL)
  const chapters = await p.findChapters(list)
  assert.equal(chapters[0].id, viewer(1))
})
