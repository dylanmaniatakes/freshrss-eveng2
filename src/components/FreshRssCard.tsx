import { useState } from 'react'
import { t } from '../lib/i18n'

export function FreshRssCard({
  url,
  user,
  auth,
  onChange,
  onToast,
}: {
  url: string
  user: string
  auth: string
  onChange: (patch: { freshRssUrl: string; freshRssUser: string; freshRssAuth: string }) => void
  onToast: (message: string) => void
}) {
  const [draftUrl, setDraftUrl] = useState(url)
  const [draftUser, setDraftUser] = useState(user)
  const [draftAuth, setDraftAuth] = useState(auth)

  const save = () => {
    const cleanUrl = draftUrl.trim().replace(/\/+$/, '')
    if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
      onToast(t('Use uma URL http(s) válida'))
      return
    }
    onChange({ freshRssUrl: cleanUrl, freshRssUser: draftUser.trim(), freshRssAuth: draftAuth.trim() })
    onToast(t('FreshRSS salvo'))
  }

  const clear = () => {
    setDraftUrl(''); setDraftUser(''); setDraftAuth('')
    onChange({ freshRssUrl: '', freshRssUser: '', freshRssAuth: '' })
    onToast(t('FreshRSS removido'))
  }

  const fieldStyle = { width: '100%', boxSizing: 'border-box' as const, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', color: 'inherit' }

  return (
    <div className="settings-card">
      <div className="settings-card__head">
        <h2>{t('FreshRSS')}</h2>
        <span className="settings-card__hint">{t('conexão direta')}</span>
      </div>
      <div className="setting-row setting-row--stack">
        <span className="setting-row__label">{t('URL da instância')}</span>
        <input value={draftUrl} onChange={(e) => setDraftUrl(e.target.value)} placeholder="https://rss.example.com" style={fieldStyle} />
      </div>
      <div className="setting-row setting-row--stack">
        <span className="setting-row__label">{t('Usuário')}</span>
        <input value={draftUser} onChange={(e) => setDraftUser(e.target.value)} placeholder="username" style={fieldStyle} autoCapitalize="off" autoCorrect="off" />
      </div>
      <div className="setting-row setting-row--stack">
        <span className="setting-row__label">{t('Senha da API ou token')}</span>
        <input value={draftAuth} onChange={(e) => setDraftAuth(e.target.value)} placeholder={t('senha da API ou usuario/token')} type="password" style={fieldStyle} autoCapitalize="off" autoCorrect="off" />
        <span className="setting-row__desc">{t('Use a senha da API do FreshRSS (Preferências → API). O app busca categorias, feeds e artigos diretamente da sua instância.')}</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn--soft btn--sm" onClick={save}>{t('Salvar')}</button>
        {(url || user || auth) && <button className="btn btn--ghost btn--sm" onClick={clear}>{t('Remover')}</button>}
      </div>
      <p className="settings-note">{t('Quando configurado, o FreshRSS substitui o snapshot padrão e alimenta o app e os óculos.')}</p>
    </div>
  )
}
