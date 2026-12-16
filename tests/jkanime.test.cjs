const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const { stripTypeScriptTypes } = require("node:module")
const { join } = require("node:path")
const test = require("node:test")
const vm = require("node:vm")

const source = stripTypeScriptTypes(readFileSync(join(__dirname, "../src/JkAnime/main.ts"), "utf8"))
const seriesUrl = "https://jkanime.net/airing/"
// Current series pages render links in JS and can report 0 in the metadata.
const seriesHtml = `<meta name="csrf-token" content="token+/=">
    <li><span>Episodios:</span> 0</li>
    <script>url: 'https://jkanime.net/ajax/episodes/4954/'+ pag</script>`

function response(data, status = 200, cookies = {}) {
    // Seanime's text/json methods are synchronous and cookies is a record.
    return { ok: status >= 200 && status < 300, status, cookies,
        text: () => data, json: () => data }
}

function provider(fetch) {
    return vm.runInNewContext(`${source}\nnew Provider()`, { fetch })
}

test("airing series gets published episodes with the matching CSRF session", async () => {
    const p = provider(async (url, options) => {
        if (url === seriesUrl) return response(seriesHtml, 200, { "jkanime-session": "session", "XSRF-TOKEN": "xsrf" })
        assert.equal(url, "https://jkanime.net/ajax/episodes/4954/1")
        assert.equal(options.method, "POST")
        assert.equal(options.body, "_token=token%2B%2F%3D")
        assert.equal(options.headers.Cookie, "jkanime-session=session; XSRF-TOKEN=xsrf")
        assert.equal(options.headers.Referer, seriesUrl)
        assert.equal(options.headers.Origin, "https://jkanime.net")
        assert.equal(options.headers["X-Requested-With"], "XMLHttpRequest")
        assert.match(options.headers["Content-Type"], /^application\/x-www-form-urlencoded/)
        return response({ data: [{ number: 2, title: "Second" }, { number: 1 }], last_page: 1 })
    })
    const episodes = JSON.parse(JSON.stringify(await p.findEpisodes("airing")))
    assert.deepEqual(episodes, [
        { id: "airing/1", number: 1, url: `${seriesUrl}1/`, title: "Episodio 1" },
        { id: "airing/2", number: 2, url: `${seriesUrl}2/`, title: "Second" },
    ])
})

test("loads every API page, independent of the HTML episode count", async () => {
    const calls = []
    const p = provider(async (url) => {
        if (url === seriesUrl) return response(seriesHtml)
        const page = Number(url.split("/").pop())
        calls.push(page)
        return response({ data: [{ number: page }], last_page: 7, per_page: 16, total: 97 })
    })
    assert.deepEqual(Array.from(await p.findEpisodes("airing"), ep => ep.number), [1, 2, 3, 4, 5, 6, 7])
    assert.deepEqual(calls, [1, 2, 3, 4, 5, 6, 7])
})

test("Firefly Wedding returns episode 1 without a last-episode link", async () => {
    const id = "hotaru-no-yomeiri"
    const html = seriesHtml.replace("4954", "4960")
    const p = provider(async url => {
        if (url === `https://jkanime.net/${id}/`) return response(html)
        assert.equal(url, "https://jkanime.net/ajax/episodes/4960/1")
        return response({ data: [{ number: 1, title: "Hotaru no Yomeiri - 1" }], last_page: 1, total: 1, per_page: 16 })
    })
    const episodes = await p.findEpisodes(id)
    assert.equal(episodes.length, 1)
    assert.equal(episodes[0].url, "https://jkanime.net/hotaru-no-yomeiri/1/")
})

test("uses total/per_page if last_page is absent", async () => {
    const p = provider(async url => url === seriesUrl ? response(seriesHtml) :
        response({ data: [{ number: Number(url.split("/").pop()) }], total: 33, per_page: 16 }))
    assert.equal((await p.findEpisodes("airing")).length, 3)
})

test("preserves fractional episodes and gaps without inventing releases", async () => {
    const p = provider(async url => url === seriesUrl ? response(seriesHtml.replace("0</li>", "12</li>")) :
        response({ data: [{ number: "3" }, { number: 1 }, { number: 3 }, { number: "1.5" },
            { number: "invalid" }, { number: 0 }, { number: -1 }], last_page: 1 }))
    assert.deepEqual(Array.from(await p.findEpisodes("airing"), ep => ep.number), [1, 1.5, 3])
})

test("empty API result does not turn planned episodes into available ones", async () => {
    const p = provider(async url => url === seriesUrl ? response(seriesHtml.replace("0</li>", "12</li>")) :
        response({ data: [], last_page: 1 }))
    assert.equal((await p.findEpisodes("airing")).length, 0)
})

test("HTTP 419 includes a useful diagnostic", async () => {
    const p = provider(async url => url === seriesUrl ? response(seriesHtml) : response("expired", 419))
    await assert.rejects(p.findEpisodes("airing"), /episode page 1 failed \(HTTP 419\)/)
})

test("failed later page is reported instead of returning a partial list", async () => {
    const p = provider(async url => url === seriesUrl ? response(seriesHtml) :
        url.endsWith("/1") ? response({ data: [{ number: 1 }], last_page: 2 }) : response("error", 503))
    await assert.rejects(p.findEpisodes("airing"), /episode page 2 failed \(HTTP 503\)/)
})

test("rejects missing CSRF, malformed API data and a failed series page", async () => {
    await assert.rejects(provider(async () => response(seriesHtml.replace(/<meta[^>]+>/, ""))).findEpisodes("airing"), /missing CSRF/)
    await assert.rejects(provider(async url => url === seriesUrl ? response(seriesHtml) : response([])).findEpisodes("airing"), /invalid episode response/)
    await assert.rejects(provider(async () => response("error", 403)).findEpisodes("airing"), /failed to load series airing \(HTTP 403\)/)
})

test("legacy pagination and static HTML fallback still work", async () => {
    const legacyHtml = `<script>ajax/pagination_episodes/123/</script><span>Episodios:</span> 2`
    const legacy = provider(async url => url === seriesUrl ? response(legacyHtml) : response([{ number: 1 }, { number: 2 }]))
    assert.equal((await legacy.findEpisodes("airing")).length, 2)
    const staticPage = provider(async () => response('<a href="https://jkanime.net/airing/2/">Episode 2</a>'))
    assert.deepEqual(Array.from(await staticPage.findEpisodes("airing"), ep => ep.number), [1, 2])
})

test("matches indexed players to their visible servers and tries another when needed", async () => {
    const html = `<a data-id="0" class="servers btn-show">Tengu</a>
        <a data-id="1" class="servers btn-show">Desu</a>
        <script>video[0] = '<iframe src="https://jkanime.net/jkplayer/tengu?a=1&amp;b=2"></iframe>';
        video[1] = '<iframe src="https://jkanime.net/jkplayer/um?id=1"></iframe>';</script>`
    const calls = []
    const p = provider(async url => {
        calls.push(url)
        if (url === seriesUrl) return response(html)
        if (url.includes('/um?')) return response('unavailable', 503)
        return response("url: 'https://cdn.example/video.m3u8?token=abc'")
    })
    const result = await p.findEpisodeServer({ url: seriesUrl, number: 1 }, 'Desu')
    assert.deepEqual(calls, [seriesUrl, 'https://jkanime.net/jkplayer/um?id=1', 'https://jkanime.net/jkplayer/tengu?a=1&b=2'])
    assert.equal(result.videoSources[0].url, 'https://cdn.example/video.m3u8?token=abc')
})

test("reports failed episode and unresolved players instead of returning empty sources", async () => {
    await assert.rejects(provider(async () => response('', 403)).findEpisodeServer({url: seriesUrl, number: 1}, 'Desu'), /HTTP 403/)
    await assert.rejects(provider(async () => response('<html></html>')).findEpisodeServer({url: seriesUrl, number: 1}, 'Desu'), /no se encontraron reproductores/)
    const p = provider(async url => url === seriesUrl ? response('<iframe src="https://jkanime.net/jkplayer/um"></iframe>') : response('no video'))
    await assert.rejects(p.findEpisodeServer({url: seriesUrl, number: 1}, 'Desu'), /fuente de vídeo no encontrada/)
})
