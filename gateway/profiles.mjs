// Profiles construct destinations themselves. Never accept arbitrary URLs from clients.
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
const allowed = [
  { pattern: /^\/manga$/, keys: ['title', 'limit', 'offset', 'includes[]', 'contentRating[]'] },
  { pattern: new RegExp(`^/manga/${uuid}/feed$`), keys: ['limit', 'offset', 'includes[]', 'order[chapter]', 'includeExternalUrl', 'includeEmptyPages'] },
  { pattern: new RegExp(`^/at-home/server/${uuid}$`), keys: [] },
]
export function resolveProfile(name, path, query) {
  if (name === 'animejara') {
    if (!(/^\/catalogo\/$/.test(path) || /^\/(?:anime|episode|movie)\/[a-z0-9-]+\/$/i.test(path))) return null
    for (const [key, value] of query) if (key !== 'q' || value.length > 200 || path !== '/catalogo/') return null
    const url = new URL(path, 'https://animejara.com')
    url.search = query.toString()
    return { url: url.href, origin: url.origin, format: 'html' }
  }
  if (name !== 'mangadex') return null
  const rule = allowed.find(item => item.pattern.test(path))
  if (!rule) return null
  for (const [key, value] of query) {
    if (!rule.keys.includes(key) || value.length > 200) return null
    if ((key === 'limit' || key === 'offset') && !/^\d{1,5}$/.test(value)) return null
    if (key === 'limit' && (+value < 1 || +value > 100)) return null
    if (key === 'includes[]' && !['cover_art', 'scanlation_group'].includes(value)) return null
    if (key === 'contentRating[]' && !['safe', 'suggestive', 'erotica'].includes(value)) return null
    if (key === 'order[chapter]' && !['asc', 'desc'].includes(value)) return null
    if (['includeExternalUrl', 'includeEmptyPages'].includes(key) && value !== '0') return null
  }
  const url = new URL(path, 'https://api.mangadex.org')
  url.search = query.toString()
  return { url: url.href, origin: url.origin, format: 'json', mangaDexChallenge: true }
}
