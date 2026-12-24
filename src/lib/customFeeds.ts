import type { CustomFeed } from '../types'
import { kvGet, kvSet } from './storage'

const KEY = 'farol:v3:custom-feeds'

export function normalizeFeedUrl(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  try {
    const url = new URL(value)
    if (!/^https?:$/.test(url.protocol)) return ''
    return url.toString()
  } catch {
    return ''
  }
}

export function parseFeedList(raw: string): CustomFeed[] {
  const text = raw.trim()
  if (!text) return []
  try {
    const parsed = text.startsWith('[') ? JSON.parse(text) : text
    if (Array.isArray(parsed)) {
      return parsed
        .map((item, index) => ({
          id: typeof item?.id === 'string' ? item.id : `feed-${index + 1}`,
          name: String(item?.name ?? item?.title ?? '').trim(),
          short: String(item?.short ?? '').trim(),
          url: normalizeFeedUrl(String(item?.url ?? item?.feed ?? '')),
        }))
        .filter((item) => item.url)
    }
  } catch {
    /* tenta linhas */
  }
  const rows: CustomFeed[] = []
  for (const line of text.split(/\r?\n/)) {
    const row = line.trim()
    if (!row || row.startsWith('#')) continue
    const parts = row.split('|').map((part) => part.trim())
    const maybeUrl = parts.length >= 2 ? parts[parts.length - 1] : row
    const url = normalizeFeedUrl(maybeUrl.startsWith('http') ? maybeUrl : `https://${maybeUrl}`)
    if (!url) continue
    const name = parts.length >= 2 ? parts.slice(0, -1).join(' | ') : new URL(url).hostname
    rows.push({ id: `feed-${rows.length + 1}`, name, url })
  }
  return rows
}

export async function loadCustomFeeds(): Promise<CustomFeed[]> {
  try {
    return parseFeedList(await kvGet(KEY))
  } catch {
    return []
  }
}

export async function saveCustomFeeds(feeds: CustomFeed[]): Promise<void> {
  await kvSet(KEY, JSON.stringify(feeds))
}

import type { ArticleMeta, SourceInfo } from '../types'

function hashId(value: string): string {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h) ^ value.charCodeAt(i)
  return `c${(h >>> 0).toString(36)}`
}

function cleanText(raw: string): string {
  return raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ').trim()
}

function pickText(item: Element, names: string[]): string {
  for (const name of names) {
    const node = item.getElementsByTagName(name)[0]
    if (node?.textContent?.trim()) return node.textContent.trim()
  }
  return ''
}

function pickLink(item: Element): string {
  const links = Array.from(item.getElementsByTagName('link'))
  for (const link of links) {
    const href = link.getAttribute('href')
    const text = link.textContent?.trim() ?? ''
    const value = href || text
    if (value && /^https?:\/\//i.test(value)) return value
  }
  const guid = item.getElementsByTagName('guid')[0]?.textContent?.trim() ?? ''
  return /^https?:\/\//i.test(guid) ? guid : ''
}

function sourceIdFor(feed: CustomFeed): string {
  return `custom-${feed.id || hashId(feed.url)}`
}

export interface CustomPayload {
  sources: SourceInfo[]
  articles: ArticleMeta[]
}

export async function fetchCustomPayload(feeds: CustomFeed[]): Promise<CustomPayload> {
  const sources: SourceInfo[] = []
  const articles: ArticleMeta[] = []
  await Promise.all(feeds.map(async (feed) => {
    const id = sourceIdFor(feed)
    const name = feed.name || (() => { try { return new URL(feed.url).hostname } catch { return 'Custom feed' } })()
    const source: SourceInfo = {
      id, name: name.slice(0, 80), short: (feed.short || name).slice(0, 18),
      monogram: (feed.short || name).slice(0, 3).toUpperCase(),
      domain: (() => { try { return new URL(feed.url).hostname } catch { return '' } })(),
      color: '#2D6A4F', kind: 'Custom', tag: 'RSS', count: 0, ok: false, lastTitle: null, lastAt: null,
    }
    try {
      const res = await fetch(feed.url, { headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const xml = await res.text()
      const doc = new DOMParser().parseFromString(xml, 'text/xml')
      if (doc.querySelector('parsererror')) throw new Error('Invalid XML')
      const items = Array.from(doc.querySelectorAll('item, entry'))
      const seen = new Set<string>()
      for (const item of items) {
        const title = cleanText(pickText(item, ['title']))
        const url = pickLink(item)
        if (!title || !url || seen.has(url)) continue
        seen.add(url)
        const summary = cleanText(pickText(item, ['description', 'summary', 'encoded', 'content'])).slice(0, 300)
        const published = pickText(item, ['pubDate', 'published', 'updated', 'date'])
        const publishedAt = Number.isFinite(Date.parse(published)) ? new Date(published).toISOString() : new Date().toISOString()
        const author = cleanText(pickText(item, ['author', 'creator'])).slice(0, 120)
        const imageNode = item.querySelector('enclosure, media\\:content, media\\:thumbnail')
        const image = imageNode?.getAttribute('url') ?? ''
        articles.push({
          id: hashId(item.getAttribute('rdf:about') || url), title, sourceId: id, url, publishedAt,
          category: 'geral', summary, full: false, readingMin: 1, author, image: /^https?:/i.test(image) ? image : '',
        })
      }
      source.ok = true
      source.count = items.length
      source.lastTitle = articles.find((a) => a.sourceId === id)?.title ?? null
      source.lastAt = articles.find((a) => a.sourceId === id)?.publishedAt ?? null
    } catch {
      /* source unavailable; keep it visible with count 0 */
    }
    sources.push(source)
  }))
  articles.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  return { sources, articles }
}
