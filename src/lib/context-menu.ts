/**
 * Menu contextual do sistema (SDK 0.0.14+, app Even 2.2.9+): o overlay que o G2 abre com
 * "toque e depois toque longo". Fica entre os itens fixos do sistema (Desligar tela, Brilho e
 * Fechar o app). Aritmética pura, sem SDK, para os testes.
 *
 * Regras do SDK: no máximo 10 itens, `itemID` ≠ 0 e único, nome até 32 bytes UTF-8, rótulos
 * como verbos (o visor não reescreve o rótulo depois do toque) e o menu é reenviado em toda
 * reconstrução de página — omitir `menuObject` no rebuild apaga o menu.
 */
import type { GlassesScreen } from './gestures'

export type MenuAction = 'refresh' | 'latest' | 'saved' | 'sources' | 'save' | 'unsave'

export const MENU_IDS: Readonly<Record<MenuAction, number>> = {
  refresh: 1,
  latest: 2,
  saved: 3,
  sources: 4,
  save: 5,
  unsave: 6,
}

/** Rótulos em português; o app traduz com `t()` antes de enviar. */
export const MENU_LABELS: Readonly<Record<MenuAction, string>> = {
  refresh: 'Atualizar notícias',
  latest: 'Últimas notícias',
  saved: 'Matérias salvas',
  sources: 'Filtrar por fonte',
  save: 'Salvar matéria',
  unsave: 'Remover dos salvos',
}

export const MENU_MAX_ITEMS = 10
export const MENU_NAME_MAX_BYTES = 32

/** Itens do menu para a tela atual. Na leitura, salvar/remover vem primeiro. */
export function menuActions(screen: GlassesScreen | 'splash', saved: boolean | null): MenuAction[] {
  if (screen === 'splash') return []
  const out: MenuAction[] = []
  if (screen === 'article' && saved !== null) out.push(saved ? 'unsave' : 'save')
  out.push('refresh')
  if (screen !== 'home') out.push('latest')
  if (screen !== 'saved') out.push('saved')
  if (screen !== 'sources') out.push('sources')
  return out
}

/** Ação do clique no menu; `null` para ids que não são deste app. */
export function actionForItem(itemID: number | undefined): MenuAction | null {
  const found = (Object.entries(MENU_IDS) as Array<[MenuAction, number]>).find(([, id]) => id === itemID)
  return found ? found[0] : null
}

/** Corta o rótulo em bytes UTF-8 sem partir caractere (o limite do firmware é em bytes). */
export function fitMenuName(name: string, max = MENU_NAME_MAX_BYTES): string {
  const encoder = new TextEncoder()
  if (encoder.encode(name).length <= max) return name
  let out = ''
  for (const char of name) {
    if (encoder.encode(`${out}${char}…`).length > max) break
    out += char
  }
  return `${out.trimEnd()}…`
}
