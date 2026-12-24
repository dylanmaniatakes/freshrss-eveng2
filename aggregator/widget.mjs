/**
 * Resposta do Widget do Dashboard (Even Hub, SDK 0.0.16+).
 *
 * O app Even Realities busca `data/widget.json` no GitHub Pages a cada intervalo do manifesto
 * (`public/widget/manifest.json`) e liga cada campo a um container de texto. O Widget não faz
 * contas nem cortes: tudo chega pronto daqui, já medido com a fonte do firmware (pretext), em
 * linhas de 28 px e sem ultrapassar 512 bytes por container.
 */
import { measureTextWrap } from '@evenrealities/pretext'

/** Layout do Widget: precisa bater com `public/widget/layout.json`. */
export const WIDGET = {
  card: { width: 328, headlineLines: 4, secondLines: 2 },
  expanded: { width: 544, headlineLines: 2, stories: 3 },
}

export const WIDGET_MAX_BYTES = 500
const ZONE = 'America/Sao_Paulo'

const clockFormat = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: ZONE,
})
const dayFormat = new Intl.DateTimeFormat('en-US', { day: '2-digit', month: '2-digit', timeZone: ZONE })

const utf8 = (text) => Buffer.byteLength(text, 'utf8')

/** Hora de Brasília; a data entra quando a matéria não é do mesmo dia da edição. */
export function stampOf(iso, nowMs) {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return ''
  const sameDay = dayFormat.format(at) === dayFormat.format(nowMs)
  return sameDay ? clockFormat.format(at) : `${dayFormat.format(at)} ${clockFormat.format(at)}`
}

/** Corta a manchete por palavras até caber em `lines` linhas de `width` px, fechando com "…". */
export function fitLines(text, lines, width) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  const fits = (value) => measureTextWrap(value, width).lineCount <= lines && utf8(value) <= WIDGET_MAX_BYTES
  if (!clean) return ''
  if (fits(clean)) return clean
  const words = clean.split(' ')
  while (words.length > 1) {
    words.pop()
    const candidate = `${words.join(' ').replace(/[\s,;:.–—-]+$/u, '')}…`
    if (fits(candidate)) return candidate
  }
  let single = words[0] ?? ''
  while (single.length > 1 && !fits(`${single}…`)) single = single.slice(0, -1)
  return `${single}…`
}

/** Manchetes mais recentes com no máximo uma por veículo (a mesma diversidade da home). */
export function pickStories(articles, count) {
  const seen = new Set()
  const out = []
  for (const article of articles ?? []) {
    if (!article?.title) continue
    let host = article.sourceId
    try { host = new URL(article.url).hostname.replace(/^www\./i, '') } catch { /* keep sourceId */ }
    const key = `${article.sourceId}|${host}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(article)
    if (out.length === count) break
  }
  return out
}

/**
 * Monta o JSON do Widget a partir do `latest.json`. Campos vazios ficam como string vazia: o
 * Widget limpa o container em vez de mostrar texto velho.
 */
export function buildWidget(latest, nowMs = Date.now()) {
  const sources = new Map((latest?.sources ?? []).map((source) => [source.id, source]))
  const generatedMs = Date.parse(latest?.generatedAt ?? '')
  const edition = Number.isFinite(generatedMs) ? generatedMs : nowMs
  // Alguns feeds publicam com fuso errado: horário no futuro passaria à frente de tudo.
  const current = (latest?.articles ?? []).filter((article) => {
    const at = Date.parse(article?.publishedAt ?? '')
    return !Number.isFinite(at) || at <= edition + 10 * 60_000
  })
  const stories = pickStories(current, WIDGET.expanded.stories)
  const label = (article) => {
    if (!article) return ''
    const source = sources.get(article.sourceId)
    const name = source?.short || source?.name || ''
    return [name.toUpperCase(), stampOf(article.publishedAt, nowMs)].filter(Boolean).join(' · ')
  }
  const head = `FAROL CUSTOM${Number.isFinite(generatedMs) ? ` · ${clockFormat.format(generatedMs)}` : ''}`
  const [first, second, third] = stories
  return {
    generatedAt: latest?.generatedAt ?? new Date(nowMs).toISOString(),
    head,
    total: stories.length ? `${latest?.total ?? 0} stories` : 'No news right now',
    card: {
      src1: label(first),
      top1: first ? fitLines(first.title, WIDGET.card.headlineLines, WIDGET.card.width) : 'No news right now',
      src2: label(second),
      top2: second ? fitLines(second.title, WIDGET.card.secondLines, WIDGET.card.width) : '',
    },
    expanded: {
      src1: label(first),
      top1: first ? fitLines(first.title, WIDGET.expanded.headlineLines, WIDGET.expanded.width) : 'No news right now',
      src2: label(second),
      top2: second ? fitLines(second.title, WIDGET.expanded.headlineLines, WIDGET.expanded.width) : '',
      src3: label(third),
      top3: third ? fitLines(third.title, WIDGET.expanded.headlineLines, WIDGET.expanded.width) : '',
    },
  }
}
