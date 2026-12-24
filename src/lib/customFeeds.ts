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
