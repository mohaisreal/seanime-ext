/// <reference path="./manga-provider.d.ts" />

const WEBTOON_GATEWAY = "https://api.mohaisreal.com"
const WEBTOON_ORIGIN = "https://www.webtoons.com"

class Provider {
    getSettings(): Settings { return { supportsMultiLanguage: true, supportsMultiScanlator: false } }

    async search(opts: QueryOptions): Promise<SearchResult[]> {
        return this.searchImpl(opts).catch(error => { throw String(error) })
    }
    async findChapters(id: string): Promise<ChapterDetails[]> {
        return this.chaptersImpl(id).catch(error => { throw String(error) })
    }
    async findChapterPages(id: string): Promise<ChapterPage[]> {
        return this.pagesImpl(id).catch(error => { throw String(error) })
    }

    private async searchImpl(opts: QueryOptions): Promise<SearchResult[]> {
        const query = (opts.query || "").trim()
        if (!query) return []
        const results: SearchResult[] = [], seen = new Set<string>(), errors: string[] = []
        const selected = typeof $getUserPreference === "function" ? $getUserPreference("searchLanguage") : undefined
        const languages = selected === "es" || selected === "en" ? [selected] : ["es", "en"]
        for (const language of languages) {
            try {
                const html = await this.get(`/${language}/search?keyword=${encodeURIComponent(query)}`)
                for (const item of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
                    if (!/\b_card_item\b/.test(this.attr(item[1], "class"))) continue
                    const href = this.attr(item[1], "href")
                    let url: URL
                    try { url = this.siteUrl(href, "list") } catch { continue }
                    const title = this.text(item[2].match(/<strong\b[^>]*class=["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]*?)<\/strong>/i)?.[1] || "")
                    if (!title || seen.has(url.href)) continue
                    seen.add(url.href)
                    const image = this.attr(item[2].match(/<img\b[^>]*>/i)?.[0] || "", "src")
                    results.push({ id: url.href, title: `${title} [${language.toUpperCase()}]`, synonyms: [title], image: /^https:\/\/(?:s?webtoon-phinf\.pstatic\.net)\//i.test(image) ? image : undefined })
                }
            } catch (error) { errors.push(`${language}: ${String(error)}`) }
        }
        if (errors.length === languages.length) throw new Error(`WEBTOON: no se pudo buscar. ${errors.join("; ")}`)
        return results
    }

    private async chaptersImpl(id: string): Promise<ChapterDetails[]> {
        const series = this.siteUrl(id, "list")
        const titleNo = series.searchParams.get("title_no")!
        const chapters: ChapterDetails[] = [], seen = new Set<string>()
        let lastSignature = ""
        for (let page = 1; page <= 200; page++) {
            const html = await this.get(`${series.pathname}?title_no=${titleNo}&page=${page}`)
            const found: ChapterDetails[] = []
            let repeated = false
            for (const item of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
                if (!/\bdetail_list_link\b/.test(this.attr(item[1], "class"))) continue
                let viewer: URL
                try { viewer = this.siteUrl(this.attr(item[1], "href"), "viewer") } catch { continue }
                if (viewer.searchParams.get("title_no") !== titleNo) continue
                if (/\b(?:ico_lock|fast_pass|daily_pass)\b/i.test(item[2])) continue
                const rawTitle = item[2].match(/<span\b[^>]*class=["'][^"']*\bsubj\b[^"']*["'][^>]*>([\s\S]*?)<\/span>\s*<\/span>/i)?.[1] || ""
                const number = this.text(item[2].match(/<span\b[^>]*class=["'][^"']*\btx\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] || "").replace(/^#/, "")
                const ep = viewer.searchParams.get("episode_no") || ""
                if (seen.has(viewer.href)) { repeated = true; continue }
                seen.add(viewer.href)
                found.push({ id: viewer.href, url: viewer.href, title: this.text(rawTitle) || `Episodio ${number || ep}`, chapter: number || ep, index: 0, language: series.pathname.split("/")[1] })
            }
            if (!found.length) {
                if (repeated) throw new Error("WEBTOON: la paginación no avanza.")
                if (page === 1) return []
                break
            }
            const signature = found.map(ch => ch.id).join("|")
            if (signature === lastSignature) throw new Error("WEBTOON: la paginación no avanza.")
            lastSignature = signature
            chapters.push(...found)
            const nextPage = new RegExp(`[?&](?:amp;)?page=${page + 1}(?:[&\"']|\\b)`, "i").test(html)
            if (!nextPage) break
            if (page === 200) throw new Error("WEBTOON: demasiadas páginas de episodios.")
        }
        chapters.reverse()
        return chapters.map((chapter, index) => ({ ...chapter, index }))
    }

    private async pagesImpl(id: string): Promise<ChapterPage[]> {
        const viewer = this.siteUrl(id, "viewer")
        const html = await this.get(`${viewer.pathname}?title_no=${viewer.searchParams.get("title_no")}&episode_no=${viewer.searchParams.get("episode_no")}`)
        const pages: ChapterPage[] = []
        for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
            if (!/(?:^|\s)_images(?:\s|$)/.test(this.attr(match[0], "class"))) continue
            const url = this.attr(match[0], "data-url") || this.attr(match[0], "src")
            if (!/^https:\/\/(?:s?webtoon-phinf\.pstatic\.net)\//i.test(url)) continue
            pages.push({ url, index: pages.length, headers: { Referer: viewer.href } })
        }
        if (!pages.length) throw new Error("WEBTOON: este episodio no está disponible públicamente o necesita acceso en la web.")
        return pages
    }

    private siteUrl(raw: string, type: "list" | "viewer"): URL {
        // Repair episode IDs cached by 0.1.0/0.1.1: Goja's URL search setter
        // can retain the leading '?' and serialize it as '??'.
        const u = new URL(this.decode(raw).replace(/\?{2,}/g, "?"), WEBTOON_ORIGIN)
        const pattern = type === "list" ? /^\/(?:es|en)\/[a-z0-9-]+\/[a-z0-9-]+\/list$/i : /^\/(?:es|en)\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/viewer$/i
        if (u.origin !== WEBTOON_ORIGIN || !pattern.test(u.pathname) || !/^[1-9]\d{0,8}$/.test(u.searchParams.get("title_no") || "")) throw new Error("WEBTOON: enlace inválido.")
        const title = u.searchParams.get("title_no")!
        const episode = u.searchParams.get("episode_no")
        if (type === "viewer" && !/^[1-9]\d{0,8}$/.test(episode || "")) throw new Error("WEBTOON: episodio inválido.")
        return new URL(`${WEBTOON_ORIGIN}${u.pathname}?title_no=${title}` + (type === "viewer" ? `&episode_no=${episode}` : ""))
    }

    private async get(path: string): Promise<string> {
        const preference = typeof $getUserPreference === "function" ? $getUserPreference("gatewayUrl") : undefined
        const input = typeof preference === "string" && preference.trim() ? preference.trim() : WEBTOON_GATEWAY
        let gateway: URL
        try { gateway = new URL(input) } catch { throw new Error("WEBTOON: URL del gateway inválida.") }
        if (!/^https?:$/.test(gateway.protocol) || gateway.username || gateway.password || gateway.search || gateway.hash) throw new Error("WEBTOON: usa una URL HTTP(S) sin credenciales ni parámetros.")
        const response = await fetch(`${gateway.href.replace(/\/+$/, "")}/v1/webtoon${path}`)
        if (!response.ok) throw new Error(`WEBTOON: gateway HTTP ${response.status}.`)
        const data = await response.json()
        if (typeof data.content !== "string" || data.upstreamStatus >= 400) throw new Error(`WEBTOON: la página no está disponible (HTTP ${data.upstreamStatus || "desconocido"}).`)
        return data.content
    }
    private attr(html: string, name: string): string { return this.decode(html.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] || "") }
    private text(html: string): string { return this.decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim() }
    private decode(value: string): string {
        return value.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec, hex, named) => {
            if (dec || hex) return String.fromCodePoint(parseInt(dec || hex, hex ? 16 : 10))
            const entities: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " }
            return entities[named.toLowerCase()] || all
        })
    }
}
