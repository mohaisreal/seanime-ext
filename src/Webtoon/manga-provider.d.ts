declare type SearchResult = { id: string; title: string; synonyms?: string[]; year?: number; image?: string }
declare type ChapterDetails = { id: string; url: string; title?: string; chapter: string; index: number; scanlator?: string; language?: string; updatedAt?: string }
declare type ChapterPage = { url: string; index: number; headers: Record<string, string> }
declare type QueryOptions = { query: string; year?: number }
declare type Settings = { supportsMultiLanguage: boolean; supportsMultiScanlator: boolean }
declare function $getUserPreference(key: string): string | undefined
