/// <reference path="./manga-provider.d.ts" />

// Used when the preference has not yet been saved.
const MANGADEX_GATEWAY = "https://api.mohaisreal.com"

class Provider {
    getSettings(): Settings { return { supportsMultiLanguage: true, supportsMultiScanlator: true } }

    async search(opts: QueryOptions): Promise<SearchResult[]> {
        const query = (opts.query || "").trim()
        if (!query) return []
        const data = await this.request(`/manga?title=${encodeURIComponent(query)}&limit=25&includes%5B%5D=cover_art`)
        if (!Array.isArray(data.data)) throw new Error("MangaDex: respuesta de búsqueda inválida.")
        return data.data.map((item: any) => {
            const titles: string[] = Object.values(item.attributes?.title || {})
            const title = item.attributes?.title?.en || titles[0] || item.id
            const cover = item.relationships?.find((r: any) => r.type === "cover_art")?.attributes?.fileName
            return { id: item.id, title, synonyms: titles.filter(t => t !== title), year: item.attributes?.year || undefined,
                image: cover ? `https://uploads.mangadex.org/covers/${item.id}/${cover}.256.jpg` : undefined }
        })
    }

    async findChapters(id: string): Promise<ChapterDetails[]> {
        this.checkId(id)
        const chapters: ChapterDetails[] = []
        let pageSize = 500
        for (let offset = 0; ; offset += pageSize) {
            if (offset > 10000) throw new Error("MangaDex: demasiados capítulos para recuperar.")
            const pagePath = () => `/manga/${id}/feed?limit=${pageSize}&offset=${offset}&includes%5B%5D=scanlation_group&order%5Bchapter%5D=asc&includeExternalUrl=0&includeEmptyPages=0`
            let data: any
            try { data = await this.request(pagePath()) }
            catch (error) {
                // Older gateway releases cap feed requests at 100.
                if (offset !== 0 || !String(error).includes("gateway HTTP 400")) throw error
                pageSize = 100
                data = await this.request(pagePath())
            }
            if (!Array.isArray(data.data) || !Number.isInteger(data.total)) throw new Error("MangaDex: paginación inválida.")
            for (const item of data.data) {
                const attr = item.attributes || {}, number = attr.chapter || "0"
                const groups = (item.relationships || []).filter((r: any) => r.type === "scanlation_group").map((r: any) => r.attributes?.name).filter(Boolean)
                chapters.push({ id: item.id, url: `https://mangadex.org/chapter/${item.id}`, title: attr.title || `Capítulo ${number}`,
                    chapter: number, index: chapters.length, scanlator: groups.join(", ") || undefined,
                    language: attr.translatedLanguage, updatedAt: attr.publishAt })
            }
            if (offset + data.data.length >= data.total) break
            if (!data.data.length) throw new Error("MangaDex: la paginación no avanza.")
        }
        return chapters
    }

    async findChapterPages(id: string): Promise<ChapterPage[]> {
        this.checkId(id)
        const data = await this.request(`/at-home/server/${id}`)
        if (!/^https:\/\/[^/]+$/i.test(data.baseUrl || "") || !/^[a-f0-9]+$/i.test(data.chapter?.hash || "") || !Array.isArray(data.chapter?.data)) throw new Error("MangaDex: respuesta de imágenes inválida.")
        return data.chapter.data.map((filename: string, index: number) => {
            if (!/^[a-z0-9._-]+$/i.test(filename)) throw new Error("MangaDex: nombre de página inválido.")
            // Non-empty headers tell Seanime to use its image proxy; direct
            // webview requests can be rejected or replaced by the image CDN.
            return { url: `${data.baseUrl}/data/${data.chapter.hash}/${filename}`, index, headers: { Referer: "https://mangadex.org/" } }
        })
    }

    private checkId(id: string): void {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("MangaDex: ID inválido.")
    }

    private async request(path: string): Promise<any> {
        const configured = typeof $getUserPreference === "function" ? $getUserPreference("gatewayUrl") : undefined
        const value = typeof configured === "string" && configured.trim() ? configured.trim() : MANGADEX_GATEWAY
        let parsed: URL
        try { parsed = new URL(value) } catch { throw new Error("MangaDex: URL del gateway inválida en la configuración.") }
        if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error("MangaDex: usa una URL HTTP(S) sin credenciales, consulta ni fragmento.")
        const base = parsed.href.replace(/\/+$/, "")
        const response = await fetch(`${base}/v1/mangadex${path}`)
        if (!response.ok) throw new Error(`MangaDex: gateway HTTP ${response.status}.`)
        const data = await response.json()
        if (data.result === "error" || data.error) throw new Error(`MangaDex: ${data.error || "error de la API"}`)
        return data
    }
}
