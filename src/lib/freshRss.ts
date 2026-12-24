import type { ArticleMeta, CategoryId, SourceInfo } from '../types'

export interface FreshRssConfig {
  url: string
  user: string
  auth: string
}

export interface FreshRssData {
  sources: SourceInfo[]
  articles: ArticleMeta[]
}

const COLORS = ['#2D6A4F', '#3B5C93', '#B3402F', '#6B4A9E', '#B96A18', '#A64A74', '#2C7A78', '#7A6128']

function hashId(value: string): string {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h) ^ value.charCodeAt(i)
  return `r${(h >>> 0).toString(36)}`
}

function colorFor(id: string): string {
  return COLORS[Math.abs(parseInt(hashId(id).slice(1), 36)) % COLORS.length] ?? COLORS[0]
}

function stripHtml(input: string): string {
  return String(input || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function baseUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '')
  if (!clean) return ''
  return /\/greader\.php$/i.test(clean) ? clean : `${clean}/api/greader.php`
}

async function authorize(base: string, config: FreshRssConfig): Promise<string> {
  if (config.auth.includes('/')) return `GoogleLogin auth=${config.auth.trim()}`
  const body = new URLSearchParams({ Email: config.user.trim(), Passwd: config.auth })
  const res = await fetch(`${base}/accounts/ClientLogin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`FreshRSS login HTTP ${res.status}`)
  const text = await res.text()
  const sid = text.match(/^SID=(.+)$/m)?.[1]?.trim() ?? text.match(/^Auth=(.+)$/m)?.[1]?.trim()
  if (!sid) throw new Error('FreshRSS login did not return a token')
  return `GoogleLogin auth=${sid}`
}

async function getJson<T>(base: string, authorization: string, path: string): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    headers: { Authorization: authorization, accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`FreshRSS HTTP ${res.status}`)
  return (await res.json()) as T
}

function mapCategory(labels: Array<{ label?: string } | string>): CategoryId {
  const text = labels.map((label) => (typeof label === 'string' ? label : label.label ?? '')).join(' ').toLowerCase()
  if (/politic|government|election|world|military|defen[cs]e|war|international/.test(text)) return 'politica'
  if (/econom|business|market|financ|money|stock/.test(text)) return 'economia'
  if (/sport|football|nba|nfl|soccer|baseball|tennis/.test(text)) return 'esportes'
  if (/tech|software|ai|artificial intelligence|science|engineering|cyber|program/.test(text)) return 'tecnologia'
  if (/culture|entertainment|movie|film|music|art|book|game/.test(text)) return 'cultura'
  if (/health|medical|medicine|fitness/.test(text)) return 'saude'
  if (/city|cities|local|transit/.test(text)) return 'cidades'
  if (/justice|law|court|crime|legal/.test(text)) return 'justica'
  if (/science|space|climate|environment|research/.test(text)) return 'ciencia'
  return 'geral'
}

interface FreshSubscription {
  id: string
  title: string
  categories?: Array<{ label?: string }>
  htmlUrl?: string
  url?: string
}

interface FreshItem {
  id: string
  title?: string
  canonical?: Array<{ href?: string }>
  alternate?: Array<{ href?: string }>
  categories?: string[]
  origin?: { streamId?: string; title?: string; htmlUrl?: string }
  summary?: { content?: string }
  content?: { content?: string }
  published?: number
  timestampUsec?: string
  author?: string
  enclosure?: Array<{ href?: string }>
}

export async function fetchFreshRss(config: FreshRssConfig): Promise<FreshRssData> {
  const base = baseUrl(config.url)
  if (!base) throw new Error('FreshRSS URL is empty')
  const authorization = await authorize(base, config)
  const [subs, stream] = await Promise.all([
    getJson<{ subscriptions?: FreshSubscription[] }>(base, authorization, '/reader/api/0/subscription/list?output=json'),
    getJson<{ items?: FreshItem[] }>(base, authorization, '/reader/api/0/stream/contents/user/-/state/com.google/reading-list?n=100&output=json'),
  ])

  const subscriptions = subs.subscriptions ?? []
  const byId = new Map<string, SourceInfo>()
  for (const sub of subscriptions) {
    const id = sub.id
    const label = sub.categories?.[0]?.label ?? 'News'
    let domain = ''
    try { domain = new URL(sub.htmlUrl || sub.url || '').hostname.replace(/^www\./i, '') } catch { /* ignore */ }
    const count = 0
    byId.set(id, {
      id,
      name: (sub.title || id).slice(0, 80),
      short: (sub.title || id).slice(0, 18),
      monogram: (sub.title || 'FR').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 3).toUpperCase() || 'FR',
      domain,
      color: colorFor(id),
      kind: 'FreshRSS',
      tag: label.slice(0, 40),
      count,
      ok: true,
      lastTitle: null,
      lastAt: null,
    })
  }

  const articles: ArticleMeta[] = []
  const seen = new Set<string>()
  for (const item of stream.items ?? []) {
    const url = item.canonical?.[0]?.href || item.alternate?.[0]?.href || ''
    const title = stripHtml(item.title || '')
    const sourceId = item.origin?.streamId || 'fresh-rss'
    if (!url || !title || seen.has(url)) continue
    seen.add(url)
    if (!byId.has(sourceId)) {
      const originTitle = item.origin?.title || 'FreshRSS'
      let domain = ''
      try { domain = new URL(item.origin?.htmlUrl || url).hostname.replace(/^www\./i, '') } catch { /* ignore */ }
      byId.set(sourceId, {
        id: sourceId, name: originTitle.slice(0, 80), short: originTitle.slice(0, 18),
        monogram: originTitle.replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 3).toUpperCase() || 'FR',
        domain, color: colorFor(sourceId), kind: 'FreshRSS', tag: 'News', count: 0, ok: true, lastTitle: null, lastAt: null,
      })
    }
    const publishedMs = item.published ? item.published * 1000 : Number(item.timestampUsec) / 1000
    const publishedAt = Number.isFinite(publishedMs) ? new Date(publishedMs).toISOString() : new Date().toISOString()
    const rawContent = item.content?.content || item.summary?.content || ''
    const summary = stripHtml(rawContent).slice(0, 400)
    const labels = item.categories ?? []
    const category = mapCategory(labels)
    const enclosure = item.enclosure?.[0]?.href
    articles.push({
      id: hashId(item.id || url),
      title,
      sourceId,
      url,
      publishedAt,
      category,
      summary,
      full: false,
      readingMin: Math.max(1, Math.round(summary.split(/\s+/).length / 200)),
      author: item.author || '',
      image: enclosure && /^https?:/i.test(enclosure) ? enclosure : '',
    })
  }
  articles.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  for (const source of byId.values()) {
    const items = articles.filter((article) => article.sourceId === source.id)
    source.count = items.length
    source.ok = true
    source.lastTitle = items[0]?.title ?? null
    source.lastAt = items[0]?.publishedAt ?? null
  }
  const sources = [...byId.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return { sources, articles }
}
