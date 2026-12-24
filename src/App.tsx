import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ArticleFull,
  ArticleMeta,
  CategoryId,
  CustomFeed,
  LatestPayload,
  LoadOrigin,
  SavedIndexEntry,
  Settings,
  SourceInfo,
  TabId,
} from './types'
import { FALLBACK_SOURCES, CATEGORY_META } from './data/meta'
import {
  clearFarolCache,
  DEFAULT_SETTINGS,
  kvGet,
  kvSet,
  loadBookmark,
  loadBookmarkIndex,
  loadSettings,
  removeBookmark,
  saveBookmark,
  saveSettings,
} from './lib/storage'
import { fetchArticle, fetchLatestWithFallback } from './lib/api'
import { GlassesUI, type GlassesSnapshot, type GlassesStatus } from './lib/glasses'
import { fetchCustomPayload, loadCustomFeeds, saveCustomFeeds, type CustomPayload } from './lib/customFeeds'
import { fetchFreshRss } from './lib/freshRss'
import { generatedLabel } from './lib/time'
import { resolveLanguage, setActiveLanguage, t } from './lib/i18n'
import { Header } from './components/Header'
import { Ticker } from './components/Ticker'
import { FilterBar } from './components/FilterBar'
import { Hero } from './components/Hero'
import { Feed, FEED_PAGE } from './components/Feed'
import { FeedMenu } from './components/FeedMenu'
import { SourceRail } from './components/SourceRail'
import { BottomNav } from './components/BottomNav'
import { Reader } from './components/Reader'
import { SearchView } from './components/SearchView'
import { SavedView } from './components/SavedView'
import { SettingsView } from './components/SettingsView'
import { SourceSheet } from './components/SourceSheet'
import { Toast, type ToastMessage } from './components/Toast'
import { TipCard } from './components/TipCard'
import { BootSplash, FeedSkeleton } from './components/Boot'
import { EmptyArt } from './components/Art'
import { RefreshIcon, WifiOffIcon } from './components/Icons'

const RECENT_KEY = 'farol:recent-searches'
const SESSION_KEY = 'farol:v3:gsession'

function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string').slice(0, 6) : []
  } catch {
    return []
  }
}

function mixKey(article: ArticleMeta): string {
  if (!article.sourceId.startsWith('custom-')) return article.sourceId
  try {
    return `${article.sourceId}|${new URL(article.url).hostname.replace(/^www\./i, '')}`
  } catch {
    return article.sourceId
  }
}

function interleaveBySource(articles: ArticleMeta[]): ArticleMeta[] {
  const buckets = new Map<string, ArticleMeta[]>()
  for (const article of articles) {
    const key = mixKey(article)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(article)
    else buckets.set(key, [article])
  }
  const out: ArticleMeta[] = []
  let index = 0
  let added = true
  while (added) {
    added = false
    for (const bucket of buckets.values()) {
      if (index < bucket.length) {
        out.push(bucket[index])
        added = true
      }
    }
    index += 1
  }
  return out
}

const HERO_CATEGORIES = new Set(['politica', 'economia', 'mundo', 'justica', 'cidades', 'ciencia', 'saude'])
const LOW_SIGNAL = /(lotof[aá]cil|quina|mega-sena|lotomania|sorteio|resultado do|hor[oó]scopo|bbb|celebridade|fofoca)/i
const HARD_NEWS = /(elei[çc][ãa]o|elei[çc][õo]es|governo|congresso|senado|c[âa]mara|stf|supremo|economia|d[óo]lar|juros|infla[çc][ãa]o|guerra|acordo|presidente|lula|bolsonaro|pol[íi]cia|crime|julgamento|pris[ãa]o|morte|acidente|greve|reforma|tarifa|ibovespa|ministro|deputado|senador|justi[çc]a|ataque|bomba|terremoto|cat[áa]strofe)/i
const FEATURE = /(golfinhos|baleias|mirante|arquip[ée]lago|praia|viagem|turismo|curiosidade|natureza|fotos|imagens|v[íi]deo|p[ôo]r do sol|receita|restaurante|hotel|destino)/i

/** Escolhe a manchete do topo: notícia dura e recente acima de curiosidade/feature. */
function pickHero(articles: ArticleMeta[]): ArticleMeta | null {
  const candidates = articles.slice(0, 25)
  if (!candidates.length) return null
  let best = candidates[0]
  let bestScore = Number.NEGATIVE_INFINITY
  for (const article of candidates) {
    let score = 0
    if (HERO_CATEGORIES.has(article.category)) score += 3
    if (article.category === 'geral') score += 1
    if (article.full) score += 1
    score += Math.min(1, article.readingMin * 0.1)
    if (HARD_NEWS.test(article.title)) score += 2.5
    if (FEATURE.test(article.title)) score -= 5
    if (article.title.length > 130) score -= 1.5
    if (LOW_SIGNAL.test(article.title)) score -= 6
    const ageHours = Math.max(0, (Date.now() - Date.parse(article.publishedAt)) / 3_600_000)
    score -= Math.min(3, ageHours * 0.05)
    if (score > bestScore) {
      best = article
      bestScore = score
    }
  }
  return best
}

interface ReaderState {
  meta: ArticleMeta
  article: ArticleFull | null
  loading: boolean
  retrying?: boolean
}

export default function App() {
  const bootStart = useRef(Date.now())
  const [latest, setLatest] = useState<LatestPayload | null>(null)
  const [origin, setOrigin] = useState<LoadOrigin>({ kind: 'none', at: 0 })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [customFeeds, setCustomFeeds] = useState<CustomFeed[]>([])
  const [customData, setCustomData] = useState<CustomPayload>({ sources: [], articles: [] })
  const [freshData, setFreshData] = useState<{ sources: SourceInfo[]; articles: ArticleMeta[] } | null>(null)
  const [saved, setSaved] = useState<SavedIndexEntry[]>([])
  const [tab, setTab] = useState<TabId>('agora')
  const [category, setCategory] = useState<CategoryId | 'tudo'>('tudo')
  const [sourceFilter, setSourceFilter] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [recent, setRecent] = useState<string[]>([])
  const [reader, setReader] = useState<ReaderState | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [feedMenuOpen, setFeedMenuOpen] = useState(false)
  const [feedVisible, setFeedVisible] = useState(FEED_PAGE)
  const feedAnchor = useRef<{ id: string; index: number; viewportTop: number; scrollY: number; tab: TabId } | null>(null)
  const pendingFeedRestore = useRef(false)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [glassesStatus, setGlassesStatus] = useState<GlassesStatus>({ state: 'connecting' })
  const [booting, setBooting] = useState(true)
  const [splashLeaving, setSplashLeaving] = useState(false)
  const [restored, setRestored] = useState(false)

  const latestRef = useRef<LatestPayload | null>(null)
  const settingsRef = useRef(settings)
  const savedRef = useRef(saved)
  const filterRef = useRef(sourceFilter)
  const feedRef = useRef<ArticleMeta[]>([])
  const sourcesRef = useRef(FALLBACK_SOURCES)
  const glassesSourcesRef = useRef(FALLBACK_SOURCES)
  const refreshRef = useRef<(manual?: boolean) => Promise<void>>(async () => undefined)
  const toggleSaveRef = useRef<(article: ArticleMeta) => Promise<boolean>>(async () => false)
  const glassesRef = useRef<GlassesUI | null>(null)
  const pendingGlassesRef = useRef<GlassesSnapshot | null>(null)
  const sessionTimer = useRef<number | null>(null)

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'default') => {
    setToast({ id: Date.now() + Math.random(), text, tone })
  }, [])
  const dismissToast = useCallback(() => setToast(null), [])

  const freshConfigured = Boolean(settings.freshRssUrl.trim() && settings.freshRssAuth.trim())

  const sources = useMemo(() => {
    if (freshConfigured && freshData?.sources.length) return freshData.sources
    const base = latest?.sources?.length ? latest.sources : (customData.sources.length ? [] : FALLBACK_SOURCES)
    return [...base, ...customData.sources]
  }, [freshConfigured, freshData, latest, customData])

  const sourceMap = useMemo(() => new Map(sources.map((source) => [source.id, source])), [sources])

  const enabledSet = useMemo(() => {
    if (settings.enabledSources === null) return new Set(sources.map((source) => source.id))
    return new Set(settings.enabledSources)
  }, [settings.enabledSources, sources])

  const allArticles = useMemo(() => {
    if (freshConfigured && freshData?.articles.length) return freshData.articles
    const merged = [...customData.articles, ...(latest?.articles ?? [])]
    return merged.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  }, [freshConfigured, freshData, latest, customData])

  const displayLatest = useMemo(() => {
    if (freshConfigured && freshData) {
      return {
        generatedAt: new Date().toISOString(), version: 3, locale: 'en', total: freshData.articles.length,
        sources: freshData.sources, categories: [], health: [], articles: freshData.articles,
      } satisfies LatestPayload
    }
    return latest ? { ...latest, sources, articles: allArticles, total: allArticles.length } : null
  }, [freshConfigured, freshData, latest, sources, allArticles])

  const baseArticles = useMemo(() => {
    return allArticles.filter(
      (article) => enabledSet.has(article.sourceId) && (!sourceFilter || article.sourceId === sourceFilter),
    )
  }, [allArticles, enabledSet, sourceFilter])

  const categoryCounts = useMemo(() => {
    const counts = new Map<CategoryId | 'tudo', number>()
    counts.set('tudo', baseArticles.length)
    for (const article of baseArticles) {
      counts.set(article.category, (counts.get(article.category) ?? 0) + 1)
    }
    return counts
  }, [baseArticles])

  const feed = useMemo(() => {
    const filtered = category === 'tudo' ? baseArticles : baseArticles.filter((article) => article.category === category)
    return settings.mixSources ? interleaveBySource(filtered) : filtered
  }, [baseArticles, category, settings.mixSources])

  const savedIds = useMemo(() => new Set(saved.map((entry) => entry.id)), [saved])
  const online = sources.filter((source) => source.ok).length
  const enabledCount = enabledSet.size
  const hasFilters =
    category !== 'tudo' ||
    sourceFilter !== null ||
    (settings.enabledSources !== null && settings.enabledSources.length < sources.length)
  const sourceName = sourceFilter ? (sourceMap.get(sourceFilter)?.name ?? sourceFilter) : null
  const lang = resolveLanguage(settings.language)
  setActiveLanguage(lang)

  feedRef.current = feed
  sourcesRef.current = sources
  glassesSourcesRef.current = sources.filter((source) => enabledSet.has(source.id))
  savedRef.current = saved
  filterRef.current = sourceFilter
  settingsRef.current = settings

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch }
      settingsRef.current = next
      void saveSettings(next)
      void kvSet('farol.freshrss.url', next.freshRssUrl)
      void kvSet('farol.freshrss.user', next.freshRssUser)
      void kvSet('farol.freshrss.auth', next.freshRssAuth)
      return next
    })
  }, [])

  const changeCustomFeeds = useCallback((next: CustomFeed[]) => {
    setCustomFeeds(next)
    void saveCustomFeeds(next)
  }, [])

  useEffect(() => {
    let alive = true
    if (!customFeeds.length) {
      setCustomData({ sources: [], articles: [] })
      return
    }
    void fetchCustomPayload(customFeeds).then((data) => { if (alive) setCustomData(data) })
    return () => { alive = false }
  }, [customFeeds])

  useEffect(() => {
    let alive = true
    if (!freshConfigured) {
      setFreshData(null)
      return
    }
    void fetchFreshRss({ url: settings.freshRssUrl, user: settings.freshRssUser, auth: settings.freshRssAuth })
      .then((data) => { if (alive) setFreshData(data) })
      .catch(() => { if (alive) setFreshData(null) })
    return () => { alive = false }
  }, [freshConfigured, settings.freshRssUrl, settings.freshRssUser, settings.freshRssAuth])

  const refresh = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true)
      try {
        const before = latestRef.current
        const result = await fetchLatestWithFallback(manual, settingsRef.current.dataBase)
        latestRef.current = result.payload
        setLatest(result.payload)
        setOrigin(result.origin)
        if (manual) {
          if (result.origin.kind === 'none') {
            showToast(t('Sem conexão. Mostrando o que já está salvo.'))
          } else {
            const diff = before ? result.payload.total - before.total : 0
            showToast(
              diff > 0
                ? t(diff === 1 ? '{n} matéria nova na edição' : '{n} matérias novas na edição', { n: diff })
                : t('Edição já está atualizada'),
              diff > 0 ? 'accent' : 'default',
            )
          }
        }
      } catch {
        if (manual) showToast(t('Não foi possível atualizar agora. Tente de novo.'))
      } finally {
        if (manual) setRefreshing(false)
      }
    },
    [showToast],
  )
  refreshRef.current = refresh

  const toggleSave = useCallback(
    async (article: ArticleMeta): Promise<boolean> => {
      const current = savedRef.current
      const existing = current.find((entry) => entry.id === article.id)
      if (existing) {
        await removeBookmark(article.id)
        const next = current.filter((entry) => entry.id !== article.id)
        savedRef.current = next
        setSaved(next)
        showToast(t('Removido dos salvos'))
        return false
      }
      const full = await fetchArticle(article, false, settingsRef.current.dataBase)
      const content = full?.content?.trim() || article.summary || ''
      const entry: SavedIndexEntry = { ...article, savedAt: Date.now() }
      await saveBookmark(entry, content)
      const next = [entry, ...savedRef.current.filter((item) => item.id !== article.id)]
      savedRef.current = next
      setSaved(next)
      showToast(t('Salvo no seu celular'), 'accent')
      return true
    },
    [showToast],
  )
  toggleSaveRef.current = toggleSave

  const openArticle = useCallback(
    async (meta: ArticleMeta) => {
      const row = document.getElementById(`article-${meta.id}`)
      if (row && tab === 'agora') {
        const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-article-id]'))
        const index = rows.findIndex((item) => item.dataset.articleId === meta.id)
        feedAnchor.current = {
          id: meta.id,
          index: Math.max(0, index),
          viewportTop: row.getBoundingClientRect().top,
          scrollY: window.scrollY,
          tab,
        }
      } else {
        feedAnchor.current = null
      }
      setReader({ meta, article: null, loading: true })
      const isSaved = savedRef.current.some((entry) => entry.id === meta.id)
      if (isSaved) {
        const offlineCopy = await loadBookmark(meta.id)
        if (offlineCopy) {
          setReader({ meta, article: offlineCopy, loading: false })
          void fetchArticle(meta, false, settingsRef.current.dataBase).then((full) => {
            if (full?.content) {
              setReader((current) =>
                current && current.meta.id === meta.id ? { ...current, article: full, loading: false } : current,
              )
            }
          })
          return
        }
      }
      const full = await fetchArticle(meta, false, settingsRef.current.dataBase)
      setReader((current) => (current && current.meta.id === meta.id ? { meta, article: full, loading: false } : current))
    },
    [tab],
  )

  const closeReader = useCallback(() => {
    pendingFeedRestore.current = true
    setReader(null)
  }, [])

  /* Volta para a linha do artigo aberto, mesmo se a edição tiver mudado. */
  useEffect(() => {
    if (reader || !pendingFeedRestore.current) return
    pendingFeedRestore.current = false
    const anchor = feedAnchor.current
    if (!anchor || anchor.tab !== 'agora') return
    setFeedVisible((value) => Math.max(value, anchor.index + 1))
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const row = document.getElementById(`article-${anchor.id}`)
        if (row) {
          const top = row.getBoundingClientRect().top + window.scrollY - anchor.viewportTop
          window.scrollTo(0, Math.max(0, top))
        } else {
          window.scrollTo(0, Math.max(0, anchor.scrollY))
        }
      })
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [reader])

  useEffect(() => {
    setFeedVisible(FEED_PAGE)
  }, [category, sourceFilter, settings.enabledSources])

  const retryFullText = useCallback(async () => {
    const current = reader
    if (!current) return
    setReader((prev) => (prev && prev.meta.id === current.meta.id ? { ...prev, retrying: true } : prev))
    const full = await fetchArticle(current.meta, true, settingsRef.current.dataBase)
    const previousLength = current.article?.content?.length ?? 0
    const improved = Boolean(full?.content && (full.full || full.content.length > previousLength + 150))
    setReader((prev) => {
      if (!prev || prev.meta.id !== current.meta.id) return prev
      if (improved && full) return { ...prev, article: full, loading: false, retrying: false }
      return { ...prev, retrying: false }
    })
    showToast(t(improved ? 'Texto completo carregado' : 'Ainda só temos o resumo. Abra o original.'), improved ? 'accent' : 'default')
  }, [reader, showToast])

  const sendToGlasses = useCallback(
    async (meta: ArticleMeta) => {
      if (glassesStatus.state !== 'ready' || !glassesRef.current) {
        showToast(t('Abra o app no Even Hub com os óculos G2 conectados.'))
        return
      }
      const full = (await fetchArticle(meta, false, settingsRef.current.dataBase)) ?? { ...meta, content: meta.summary }
      await glassesRef.current.showArticle(full)
      showToast(t('No visor: matéria aberta'), 'accent')
    },
    [glassesStatus.state, showToast],
  )

  const toggleSource = useCallback(
    (id: string) => {
      const allIds = sources.map((source) => source.id)
      const current = settingsRef.current.enabledSources ?? allIds
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
      if (next.length === 0) {
        showToast(t('Mantenha pelo menos uma fonte ativa.'))
        return
      }
      if (sourceFilter === id && !next.includes(id)) setSourceFilter(null)
      updateSettings({ enabledSources: next.length === allIds.length ? null : next })
    },
    [sources, sourceFilter, showToast, updateSettings],
  )

  const resetFilters = useCallback(() => {
    setCategory('tudo')
    setSourceFilter(null)
    updateSettings({ enabledSources: null })
  }, [updateSettings])

  const rememberSearch = useCallback((term: string) => {
    const clean = term.trim()
    if (clean.length < 2) return
    setRecent((previous) => {
      const next = [clean, ...previous.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 6)
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const clearRecent = useCallback(() => {
    setRecent([])
    try {
      window.localStorage.removeItem(RECENT_KEY)
    } catch {
      /* ignore */
    }
  }, [])

  const changeTab = useCallback((next: TabId) => {
    setTab(next)
    requestAnimationFrame(() => window.scrollTo({ top: 0 }))
  }, [])

  const persistSession = useCallback((snapshot: GlassesSnapshot) => {
    const raw = JSON.stringify(snapshot)
    try {
      window.localStorage.setItem(SESSION_KEY, raw)
    } catch {
      /* modo privado */
    }
    if (sessionTimer.current) window.clearTimeout(sessionTimer.current)
    sessionTimer.current = window.setTimeout(() => {
      void kvSet(SESSION_KEY, raw)
    }, 120)
  }, [])

  /* boot ---------------------------------------------------------------- */
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [loadedSettings, bookmarks, recentSearches] = await Promise.all([
        loadSettings(),
        loadBookmarkIndex(),
        Promise.resolve(readRecent()),
      ])
      const feeds = await loadCustomFeeds().catch(() => [])
      const result = await fetchLatestWithFallback(false, loadedSettings.dataBase)
      if (!alive) return
      setSettings(loadedSettings)
      settingsRef.current = loadedSettings
      void kvSet('farol.freshrss.url', loadedSettings.freshRssUrl)
      void kvSet('farol.freshrss.user', loadedSettings.freshRssUser)
      void kvSet('farol.freshrss.auth', loadedSettings.freshRssAuth)
      setCustomFeeds(feeds)
      setSaved(bookmarks)
      savedRef.current = bookmarks
      setLatest(result.payload)
      latestRef.current = result.payload
      setOrigin(result.origin)
      setRecent(recentSearches)
      setLoading(false)
      const wait = Math.max(0, 900 - (Date.now() - bootStart.current))
      window.setTimeout(() => {
        if (!alive) return
        setSplashLeaving(true)
        window.setTimeout(() => alive && setBooting(false), 430)
      }, wait)
    })().catch(() => {
      if (!alive) return
      setLoading(false)
      setSplashLeaving(true)
      window.setTimeout(() => alive && setBooting(false), 430)
    })
    return () => {
      alive = false
    }
  }, [])

  /* glasses ------------------------------------------------------------- */
  useEffect(() => {
    const ui = new GlassesUI({
      getFeed: () => feedRef.current,
      getSources: () => glassesSourcesRef.current,
      getSaved: () => savedRef.current,
      getFilter: () => filterRef.current,
      setFilter: (id) => {
        setSourceFilter(id)
        if (id) setCategory('tudo')
      },
      loadArticle: (meta, force) => fetchArticle(meta, force, settingsRef.current.dataBase),
      toggleSave: (meta) => toggleSaveRef.current(meta),
      refresh: async () => {
        await refreshRef.current(false)
      },
      onStatus: (status) => {
        setGlassesStatus(status)
        if (status.state === 'ready' && pendingGlassesRef.current) {
          const snapshot = pendingGlassesRef.current
          pendingGlassesRef.current = null
          void glassesRef.current?.restore(snapshot)
        }
      },
      onSession: (snapshot) => persistSession(snapshot),
      setLanguageSetting: (language) => updateSettings({ language }),
    })
    glassesRef.current = ui
    void ui.init()
    return () => {
      ui.destroy()
      glassesRef.current = null
    }
  }, [persistSession])

  useEffect(() => {
    glassesRef.current?.setData(
      feed,
      sources.filter((source) => enabledSet.has(source.id)),
      saved,
      sourceFilter,
    )
  }, [feed, sources, saved, sourceFilter, enabledSet])

  useEffect(() => {
    if (restored || glassesStatus.state !== 'ready' || !latest) return
    setRestored(true)
    void (async () => {
      try {
        let raw = await kvGet(SESSION_KEY)
        if (!raw) {
          try {
            raw = window.localStorage.getItem(SESSION_KEY) ?? ''
          } catch {
            raw = ''
          }
        }
        if (!raw) return
        const snapshot = JSON.parse(raw) as GlassesSnapshot
        if (snapshot?.mode === 'article') {
          if (snapshot.filter) {
            setSourceFilter(snapshot.filter)
            filterRef.current = snapshot.filter
          }
          await glassesRef.current?.restore(snapshot)
        }
      } catch {
        /* sessão antiga inválida */
      }
    })()
  }, [glassesStatus.state, latest, restored])

  /* idioma -------------------------------------------------------------- */
  useEffect(() => {
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en'
    document.title = 'Farol Custom · RSS for Even G2'
    const meta = document.querySelector('meta[name="description"]')
    if (meta) {
      meta.setAttribute(
        'content',
        'Farol Custom — custom RSS news on your phone and Even Realities G2 glasses.',
      )
    }
    void glassesRef.current?.setLanguage()
  }, [lang])

  /* tema ---------------------------------------------------------------- */
  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const resolved = settings.theme === 'system' ? (media.matches ? 'dark' : 'light') : settings.theme
      root.dataset.theme = resolved
      root.style.colorScheme = resolved
      const meta = document.querySelector('meta[name="theme-color"]')
      if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0d0d0c' : '#f7f4ec')
    }
    apply()
    if (settings.theme === 'system') {
      media.addEventListener('change', apply)
      return () => media.removeEventListener('change', apply)
    }
    return undefined
  }, [settings.theme])

  useEffect(() => {
    document.documentElement.style.setProperty('--font-scale', String(settings.fontScale))
  }, [settings.fontScale])

  /* atualização automática ---------------------------------------------- */
  useEffect(() => {
    if (!settings.refreshMinutes) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return
      void refresh(false)
    }, settings.refreshMinutes * 60_000)
    return () => window.clearInterval(timer)
  }, [settings.refreshMinutes, refresh])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const at = Date.parse(latestRef.current?.generatedAt ?? '')
      if (!Number.isFinite(at) || Date.now() - at > 5 * 60_000) void refresh(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [refresh])

  /* estado global para o host ------------------------------------------ */
  useEffect(() => {
    const scope = window as unknown as {
      __getStateSnapshot?: () => string
      __restoreState?: (raw: string) => void
    }
    scope.__getStateSnapshot = () =>
      JSON.stringify({
        tab,
        category,
        sourceFilter,
        glasses: glassesRef.current?.getSnapshot() ?? null,
      })
    scope.__restoreState = (raw: string) => {
      try {
        const state = JSON.parse(raw) as {
          tab?: TabId
          category?: CategoryId | 'tudo'
          sourceFilter?: string | null
          glasses?: GlassesSnapshot | null
        }
        if (state.tab) setTab(state.tab)
        if (state.category) setCategory(state.category)
        if (state.sourceFilter !== undefined) setSourceFilter(state.sourceFilter)
        if (state.glasses) {
          pendingGlassesRef.current = state.glasses
          if (glassesRef.current) void glassesRef.current.restore(state.glasses)
        }
      } catch {
        /* snapshot inválido */
      }
    }
    return () => {
      delete scope.__getStateSnapshot
      delete scope.__restoreState
    }
  }, [tab, category, sourceFilter])

  /* derivações de tela -------------------------------------------------- */
  const heroArticle = !hasFilters && tab === 'agora' ? pickHero(feed) : null
  const listArticles = heroArticle ? feed.filter((article) => article.id !== heroArticle.id) : feed
  const tickerArticles = useMemo(() => {
    const picked: ArticleMeta[] = []
    const seen = new Set<string>()
    for (const article of latest?.articles ?? []) {
      if (LOW_SIGNAL.test(article.title)) continue
      if (seen.has(article.sourceId)) continue
      seen.add(article.sourceId)
      picked.push(article)
      if (picked.length === 6) break
    }
    return picked
  }, [latest])
  const currentCategory = category === 'tudo' ? null : CATEGORY_META[category]

  const readerSaved = reader ? savedIds.has(reader.meta.id) : false

  return (
    <div className="app">
      <a className="skip-link" href="#conteudo">{t('Pular para o conteúdo')}</a>

      <Header
        updatedAt={displayLatest?.generatedAt ?? ''}
        online={online}
        totalSources={sources.length}
        savedCount={saved.length}
        onSaved={() => changeTab('salvos')}
        onSearch={() => changeTab('buscar')}
        stale={origin.kind === 'cache'}
      />

      {tab === 'agora' && (
        <Ticker articles={tickerArticles} sourceMap={sourceMap} onOpen={(article) => void openArticle(article)} />
      )}

      {tab === 'agora' && (
        <FilterBar
          category={category}
          onCategory={setCategory}
          counts={categoryCounts}
          sourceFilter={sourceFilter}
          sourceName={sourceName}
          onClearSource={() => setSourceFilter(null)}
          onOpenSources={() => setSheetOpen(true)}
          enabledCount={enabledCount}
          totalSources={sources.length}
        />
      )}

      <main id="conteudo" className="content">
        {origin.kind === 'cache' && tab === 'agora' && (
          <div className="offline-banner" role="status">
            <WifiOffIcon size={17} />
            <span>{t('Sem sinal agora. Esta é a última edição guardada no celular.')}</span>
            <button onClick={() => void refresh(true)}>{t('Tentar')}</button>
          </div>
        )}

        {tab === 'agora' && (
          <>
            {loading && !latest ? (
              <FeedSkeleton />
            ) : latest && latest.total === 0 && allArticles.length === 0 ? (
              <div className="empty">
                <EmptyArt />
                <h2>{t('O farol ainda não acendeu')}</h2>
                <p>{t('Não recebemos a edição de hoje. Verifique sua conexão e puxe a atualização — o serviço publica notícias a cada 15 minutos.')}</p>
                <button className="btn btn--ink" onClick={() => void refresh(true)} disabled={refreshing}>
                  <RefreshIcon size={17} className={refreshing ? 'spin' : ''} />
                  {t('Buscar a edição')}
                </button>
              </div>
            ) : (
              <>
                {heroArticle && (
                  <Hero
                    article={heroArticle}
                    source={sourceMap.get(heroArticle.sourceId)}
                    saved={savedIds.has(heroArticle.id)}
                    onOpen={() => void openArticle(heroArticle)}
                    onToggleSave={() => void toggleSave(heroArticle)}
                    onGlasses={() => void sendToGlasses(heroArticle)}
                  />
                )}

                {hasFilters && (
                  <div className="filter-summary">
                    <span className="eyebrow">{t('seu recorte')}</span>
                    <h1>
                      {currentCategory ? t(currentCategory.name) : sourceName ?? t('Edição')}
                      <span>{sourceName && currentCategory ? ` · ${sourceName}` : ''}</span>
                    </h1>
                    <div className="filter-summary__row">
                      <span>{t('{n} matérias', { n: feed.length })}</span>
                      <button className="link-btn" onClick={resetFilters}>{t('limpar filtros')}</button>
                    </div>
                  </div>
                )}

                {!hasFilters && settings.showTips && (
                  <TipCard
                    onDismiss={() => updateSettings({ showTips: false })}
                    onOpenGlasses={() => {
                      changeTab('ajustes')
                      window.setTimeout(() => {
                        document.getElementById('glasses-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                      }, 200)
                    }}
                  />
                )}

                {!hasFilters && (
                  <SourceRail
                    sources={sources}
                    active={sourceFilter}
                    onPick={(id) => setSourceFilter(id)}
                    onAll={() => setSourceFilter(null)}
                    onOpenAll={() => setSheetOpen(true)}
                  />
                )}

                {!loading && (listArticles.length > 0 || !heroArticle) && (
                  <Feed
                    articles={listArticles}
                    sourceMap={sourceMap}
                    savedIds={savedIds}
                    onOpen={(article) => void openArticle(article)}
                    onToggleSave={(article) => void toggleSave(article)}
                    onRefresh={() => void refresh(true)}
                    refreshing={refreshing}
                    updatedAt={generatedLabel(displayLatest?.generatedAt ?? '')}
                    onOpenSources={() => setSheetOpen(true)}
                    totalSources={sources.length}
                    onlineSources={online}
                    onResetFilters={resetFilters}
                    hasFilters={hasFilters}
                    visible={feedVisible}
                    onLoadOlder={() => setFeedVisible((value) => Math.min(value + FEED_PAGE, listArticles.length))}
                    onOpenMenu={() => setFeedMenuOpen(true)}
                  />
                )}
              </>
            )}
          </>
        )}

        {tab === 'buscar' && (
          <SearchView
            query={searchQuery}
            onQuery={setSearchQuery}
            articles={baseArticles}
            sourceMap={sourceMap}
            savedIds={savedIds}
            onOpen={(article) => void openArticle(article)}
            onToggleSave={(article) => void toggleSave(article)}
            recent={recent}
            onRemember={rememberSearch}
            onClearRecent={clearRecent}
          />
        )}

        {tab === 'salvos' && (
          <SavedView
            saved={saved}
            sourceMap={sourceMap}
            onOpen={(entry) => void openArticle(entry)}
            onRemove={(entry) => void toggleSave(entry)}
            onExplore={() => changeTab('agora')}
          />
        )}

        {tab === 'ajustes' && (
          <SettingsView
            settings={settings}
            customFeeds={customFeeds}
            onCustomFeeds={changeCustomFeeds}
            onChange={updateSettings}
            glasses={glassesStatus}
            latest={displayLatest}
            previewArticles={feed}
            previewTotal={feed.length}
            saved={saved}
            sourceMap={sourceMap}
            enabledCount={enabledCount}
            totalSources={sources.length}
            filterName={sourceName}
            onOpenSources={() => setSheetOpen(true)}
            onRefresh={() => void refresh(true)}
            refreshing={refreshing}
            onClearCache={async () => {
              await clearFarolCache()
              await refresh(true)
            }}
            onSendTop={() => {
              const top = feed[0] ?? allArticles[0]
              if (top) void sendToGlasses(top)
              else showToast(t('Ainda não há manchete para enviar.'))
            }}
            onToast={showToast}
          />
        )}
      </main>

      <div className="nav-fade" aria-hidden="true" />

      <BottomNav tab={tab} onChange={changeTab} savedCount={saved.length} />

      {reader && (
        <Reader
          meta={reader.meta}
          article={reader.article}
          source={sourceMap.get(reader.meta.sourceId)}
          saved={readerSaved}
          fontScale={settings.fontScale}
          onFontScale={(scale) => updateSettings({ fontScale: scale })}
          onClose={closeReader}
          onToggleSave={() => void toggleSave(reader.meta)}
          onGlasses={() => void sendToGlasses(reader.meta)}
          onRetryFull={() => void retryFullText()}
          retrying={Boolean(reader.retrying)}
        />
      )}

      {sheetOpen && (
        <SourceSheet
          sources={sources}
          enabled={enabledSet}
          onToggle={toggleSource}
          onAll={() => updateSettings({ enabledSources: null })}
          onClose={() => setSheetOpen(false)}
        />
      )}

      {feedMenuOpen && (
        <FeedMenu
          total={feed.length}
          savedCount={saved.length}
          updatedAt={generatedLabel(displayLatest?.generatedAt ?? '')}
          hasFilters={hasFilters}
          glassesLabel={
            glassesStatus.state === 'ready'
              ? t('óculos conectados')
              : glassesStatus.state === 'connecting'
                ? t('procurando óculos…')
                : t('modo navegador')
          }
          onRefresh={() => {
            setFeedMenuOpen(false)
            void refresh(true)
          }}
          onFilter={() => {
            setFeedMenuOpen(false)
            setSheetOpen(true)
          }}
          onSaved={() => {
            setFeedMenuOpen(false)
            changeTab('salvos')
          }}
          onSettings={() => {
            setFeedMenuOpen(false)
            changeTab('ajustes')
          }}
          onResetFilters={() => {
            setFeedMenuOpen(false)
            resetFilters()
          }}
          onTop={() => {
            setFeedMenuOpen(false)
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onClose={() => setFeedMenuOpen(false)}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />

      {booting && <BootSplash leaving={splashLeaving} />}
    </div>
  )
}
