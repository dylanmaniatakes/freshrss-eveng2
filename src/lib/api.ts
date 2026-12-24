import type { ArticleFull, ArticleMeta, LatestPayload, LoadOrigin } from '../types'
import { loadLatestCache, readCachedArticle, saveLatestCache, cacheArticle } from './storage'
import { t } from './i18n'

const DEFAULT_BASE = 'https://g2rss.tngg.cc/data'
const SITE_BASE = (import.meta.env.VITE_DATA_BASE as string | undefined)?.replace(/\/$/, '').replace(/\/data$/, '') || 'https://g2rss.tngg.cc'
const REMOTE_BASE = (import.meta.env.VITE_DATA_BASE as string | undefined)?.replace(/\/$/, '') || DEFAULT_BASE
const LOCAL_BASE = new URL('./data', document.baseURI).href.replace(/\/$/, '')

const TIMEOUT_LATEST = 5000
const TIMEOUT_ARTICLE = 15000

export const DATA_ENDPOINT = REMOTE_BASE

export function resolveDataBase(customBase?: string): string {
  const clean = (customBase ?? '').trim().replace(/\/$/, '')
  if (clean && /^https?:\/\//i.test(clean)) return clean
  return REMOTE_BASE
}

export function resolveDataSourceBase(settings?: { dataBase?: string }): string {
  return settings ? `${resolveDataBase(settings.dataBase)}/data` : `${REMOTE_BASE}/data`
}

async function fetchJson<T>(url: string, timeout: number): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

function isLatest(value: unknown): value is LatestPayload {
  const payload = value as LatestPayload | null
  return Boolean(payload && Array.isArray(payload.articles) && typeof payload.generatedAt === 'string')
}

export interface LatestResult {
  payload: LatestPayload
  origin: LoadOrigin
}

function stamp(url: string): string {
  const joiner = url.includes('?') ? '&' : '?'
  return `${url}${joiner}t=${Date.now()}`
}

/**
 * Busca o snapshot mais novo. Tenta o GitHub Pages, depois o snapshot embutido
 * no pacote e, por fim, o cache local. Nunca lança: a UI decide o que mostrar.
 */
export async function fetchLatest(force = false, customBase?: string): Promise<LatestResult> {
  const cached = await loadLatestCache()
  const remote = `${resolveDataBase(customBase)}/data`
  const attempts: Array<{ url: string; kind: LoadOrigin['kind'] }> = [
    { url: force ? stamp(`${remote}/latest.json`) : `${remote}/latest.json`, kind: 'remote' },
    { url: `${LOCAL_BASE}/latest.json`, kind: 'local' },
  ]

  for (const attempt of attempts) {
    try {
      const payload = await fetchJson<LatestPayload>(attempt.url, TIMEOUT_LATEST)
      if (!isLatest(payload)) continue
      if (cached && Date.parse(cached.generatedAt) > Date.parse(payload.generatedAt) && attempt.kind !== 'remote') {
        return { payload: cached, origin: { kind: 'cache', at: Date.now() } }
      }
      if (!cached || cached.generatedAt !== payload.generatedAt) void saveLatestCache(payload)
      return { payload, origin: { kind: attempt.kind, at: Date.now() } }
    } catch {
      /* tenta o próximo */
    }
  }

  if (cached) return { payload: cached, origin: { kind: 'cache', at: Date.now() } }
  return {
    payload: {
      generatedAt: new Date(0).toISOString(),
      version: 0,
      locale: 'pt-BR',
      total: 0,
      sources: [],
      categories: [],
      health: [],
      articles: [],
    },
    origin: { kind: 'none', at: Date.now() },
  }
}

async function fetchLatestFromBase(base: string, force = false): Promise<LatestResult> {
  const dataBase = base.replace(/\/$/, '')
  const url = force ? stamp(`${dataBase}/latest.json`) : `${dataBase}/latest.json`
  const payload = await fetchJson<LatestPayload>(url, TIMEOUT_LATEST)
  if (!isLatest(payload)) throw new Error('payload inválido')
  void saveLatestCache(payload)
  return { payload, origin: { kind: 'remote', at: Date.now() } }
}

export async function fetchLatestWithFallback(force = false, customBase?: string): Promise<LatestResult> {
  const custom = (customBase ?? '').trim().replace(/\/$/, '')
  if (custom) {
    try {
      const customData = custom.endsWith('/data') ? custom : `${custom}/data`
      return await fetchLatestFromBase(customData, force)
    } catch {
      /* cai para o padrão */
    }
  }
  return fetchLatest(force, '')
}

export async function fetchArticle(meta: ArticleMeta, force = false, customBase?: string): Promise<ArticleFull | null> {
  const cached = await readCachedArticle<ArticleFull>(meta.id)
  // Um resumo em cache não é definitivo: o robô pode ter conseguido o texto
  // completo depois (Jina/arquivo público), então vale buscar de novo.
  if (!force && cached?.content && cached.full) return cached

  const remote = `${resolveDataBase(customBase)}/data`
  const urls = [`${remote}/a/${meta.id}.json`, `${LOCAL_BASE}/a/${meta.id}.json`]
  for (const url of urls) {
    try {
      const payload = await fetchJson<ArticleFull>(url, TIMEOUT_ARTICLE)
      if (!payload?.content && !payload?.summary) continue
      const content = payload.content || ''
      const article: ArticleFull = {
        ...meta,
        ...payload,
        id: meta.id,
        title: payload.title || meta.title,
        sourceId: payload.sourceId || meta.sourceId,
        content,
        full: typeof payload.full === 'boolean' ? payload.full : content.length > 450,
      }
      if (article.full || !cached?.content) {
        void cacheArticle(article as unknown as { id: string } & Record<string, unknown>)
      }
      if (article.full || !cached?.content || force) return article
      return cached
    } catch {
      /* próxima origem */
    }
  }

  // FreshRSS articles: extract full text through the g2rss.tngg.cc article endpoint.
  try {
    const res = await fetchJson<{ content?: string; full?: boolean }>(
      `${SITE_BASE}/article?url=${encodeURIComponent(meta.url)}`,
      TIMEOUT_ARTICLE,
    )
    if (res?.content && res.content.length > 200) {
      const article: ArticleFull = { ...meta, content: res.content, full: res.full ?? res.content.length > 450 }
      void cacheArticle(article as unknown as { id: string } & Record<string, unknown>)
      return article
    }
  } catch {
    /* keep summary */
  }

  if (cached?.content) return cached
  return { ...meta, content: meta.summary }
}

export function articleBody(article: ArticleFull): string {
  const text = article.content?.trim() || article.summary?.trim() || ''
  if (text) return text
  return t('Esta matéria ainda não tem texto disponível. Abra a versão original para ler na íntegra.')
}

export function isProbablyTruncated(article: ArticleFull): boolean {
  const content = article.content?.trim() ?? ''
  return !article.full || content.length < 240
}
