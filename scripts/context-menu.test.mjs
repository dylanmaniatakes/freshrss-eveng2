import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MENU_IDS,
  MENU_LABELS,
  MENU_MAX_ITEMS,
  MENU_NAME_MAX_BYTES,
  actionForItem,
  fitMenuName,
  menuActions,
} from '../src/lib/context-menu.ts';

const bytes = (text) => new TextEncoder().encode(text).length;

test('ids do menu: diferentes de zero, únicos e de ida e volta', () => {
  const ids = Object.values(MENU_IDS);
  assert.ok(ids.every((id) => Number.isInteger(id) && id > 0));
  assert.equal(new Set(ids).size, ids.length);
  for (const [action, id] of Object.entries(MENU_IDS)) assert.equal(actionForItem(id), action);
  assert.equal(actionForItem(0), null);
  assert.equal(actionForItem(undefined), null);
  assert.equal(actionForItem(99), null);
});

test('rótulos cabem em 32 bytes UTF-8 e o corte não parte caractere', () => {
  for (const label of Object.values(MENU_LABELS)) assert.ok(bytes(label) <= MENU_NAME_MAX_BYTES, label);
  const cut = fitMenuName('Ação '.repeat(20));
  assert.ok(bytes(cut) <= MENU_NAME_MAX_BYTES);
  assert.match(cut, /…$/);
  assert.equal(fitMenuName('Atualizar'), 'Atualizar');
});

test('itens por tela: leitura salva/remove, sem atalho para a tela atual', () => {
  assert.deepEqual(menuActions('splash', null), []);
  assert.deepEqual(menuActions('home', null), ['refresh', 'saved', 'sources']);
  assert.deepEqual(menuActions('article', false), ['save', 'refresh', 'latest', 'saved', 'sources']);
  assert.deepEqual(menuActions('article', true)[0], 'unsave');
  assert.ok(!menuActions('saved', null).includes('saved'));
  assert.ok(!menuActions('sources', null).includes('sources'));
  for (const screen of ['home', 'article', 'actions', 'sources', 'saved', 'help'])
    assert.ok(menuActions(screen, false).length <= MENU_MAX_ITEMS);
});
