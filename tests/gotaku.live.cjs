// Integration checks against the local Seanime Playground and Gotaku's live API.
// Usage: node tests/gotaku.live.cjs [http://127.0.0.1:43211]
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const base = process.argv[2] || 'http://127.0.0.1:43211'
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
const code = fs.readFileSync(path.join(__dirname, '../src/Gotaku/main.ts'), 'utf8')
async function run(method, inputs) {
  const res = await fetch(`${base}/api/v1/extensions/playground/run`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ params: { type: 'onlinestream-provider', language: 'typescript', code, function: method, inputs: { mediaId: 20, ...inputs } } }),
    signal: AbortSignal.timeout(120000),
  })
  assert.ok(res.ok, `Playground HTTP ${res.status}`)
  const result = await res.json()
  assert.ok(!result.data.value.startsWith('ERROR:'), result.data.value)
  return JSON.parse(result.data.value)
}
async function main() {
  for (const dub of [false, true]) {
    const mode = dub ? 'dub' : 'sub'
    const match = await run('search', { dub })
    assert.equal(match.subOrDub, mode)
    const episodes = await run('findEpisodes', { id: match.id })
    assert.ok(episodes.length >= 200)
    assert.equal(episodes[0].number, 1)
    assert.match(episodes[0].id, new RegExp(`::${mode}$`))
    for (const server of ['Gotaku 1', 'Gotaku 2']) {
      const stream = await run('findEpisodeServer', { episode: JSON.stringify(episodes[0]), server })
      assert.equal(stream.server, server)
      assert.equal(stream.videoSources[0].type, 'm3u8')
      assert.deepEqual(stream.videoSources[0].subtitles, [])
      const playlist = await fetch(stream.videoSources[0].url, { signal: AbortSignal.timeout(30000) })
      assert.ok(playlist.ok, `Playlist HTTP ${playlist.status}`)
      assert.match(await playlist.text(), /^#EXTM3U/)
      console.log(`OK ${mode}: ${episodes.length} episodios; ${server} entrega HLS`)
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
