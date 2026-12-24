import { useState } from 'react'
import type { CustomFeed } from '../types'
import { t } from '../lib/i18n'
import { normalizeFeedUrl } from '../lib/customFeeds'

export function CustomFeedsCard({
  feeds,
  dataBase,
  onChange,
  onDataBase,
  onToast,
}: {
  feeds: CustomFeed[]
  dataBase: string
  onChange: (next: CustomFeed[]) => void
  onDataBase: (value: string) => void
  onToast: (message: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [endpoint, setEndpoint] = useState(dataBase)

  const addFeed = () => {
    const rows = draft.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    if (!rows.length) return
    const next = [...feeds]
    for (const row of rows) {
      const parts = row.split('|').map((part) => part.trim())
      const maybeUrl = parts.length >= 2 ? parts[parts.length - 1] : row
      const url = normalizeFeedUrl(maybeUrl.startsWith('http') ? maybeUrl : `https://${maybeUrl}`)
      if (!url) continue
      const name = parts.length >= 2 ? parts.slice(0, -1).join(' | ') : new URL(url).hostname
      if (next.some((item) => item.url === url)) continue
      next.push({ id: `feed-${Date.now()}-${next.length}`, name, url })
    }
    if (next.length !== feeds.length) {
      onChange(next)
      onToast(t('Feed adicionado'))
    } else {
      onToast(t('URL de feed inválida'))
    }
    setDraft('')
  }

  return (
    <div className="settings-card">
      <div className="settings-card__head">
        <h2>{t('Feeds personalizados')}</h2>
        <span className="settings-card__hint">{t('FreshRSS ou RSS')}</span>
      </div>
      <div className="setting-row setting-row--stack">
        <span className="setting-row__label">{t('Base do snapshot')}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
            placeholder="https://seu-host/farol"
            style={{ flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', color: 'inherit' }}
          />
          <button
            className="btn btn--soft btn--sm"
            onClick={() => {
              const clean = endpoint.trim().replace(/\/$/, '')
              if (clean && !/^https?:\/\//i.test(clean)) {
                onToast(t('Use uma URL http(s) válida'))
                return
              }
              onDataBase(clean)
              onToast(t('Endpoint salvo'))
            }}
          >
            {t('Salvar')}
          </button>
        </div>
        <span className="setting-row__desc">{t('Onde o app busca latest.json e widget.json. Deixe vazio para o padrão.')}</span>
      </div>

      {feeds.length > 0 && (
        <div className="source-preview" style={{ flexWrap: 'wrap', gap: 8 }}>
          {feeds.map((feed) => (
            <span key={feed.id ?? feed.url} className="source-preview__text" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--line)', borderRadius: 999, padding: '4px 10px' }}>
              {feed.name || feed.url}
              <button
                className="icon-btn icon-btn--soft"
                aria-label={t('Remover feed')}
                onClick={() => onChange(feeds.filter((item) => item.url !== feed.url))}
                style={{ width: 22, height: 22, minWidth: 22 }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="setting-row setting-row--stack">
        <span className="setting-row__label">{t('Adicionar feed')}</span>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('Nome | https://rss.exemplo.com/feed.xml')}
          rows={2}
          style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', color: 'inherit', resize: 'vertical' }}
        />
        <button className="btn btn--soft btn--sm" onClick={addFeed}>
          {t('Adicionar')}
        </button>
        <span className="setting-row__desc">{t('Aceita uma linha por feed no formato Nome | URL, ou uma lista JSON.')}</span>
      </div>

      <p className="settings-note">
        {t('Esses feeds são gravados como fonte do seu snapshot quando o agregador roda com --sources. O widget do painel usa o mesmo snapshot.')}
      </p>
    </div>
  )
}
