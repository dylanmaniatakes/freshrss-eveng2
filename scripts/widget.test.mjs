import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { measureTextWrap } from '@evenrealities/pretext';
import { WIDGET, buildWidget, fitLines, pickStories, stampOf } from '../aggregator/widget.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const layout = read('public/widget/layout.json');
const manifest = read('public/widget/manifest.json');
const fixture = read('public/widget/fixture.json');
const VIEWS = { card: [352, 288], expanded: [576, 288] };

/** Lê `$.a.b` num objeto, como o `responseMap` do Widget. */
const pick = (data, path) => path.replace(/^\$\.?/, '').split('.').filter(Boolean).reduce((value, key) => value?.[key], data);

test('layout: as duas vistas respeitam limites, ids e grade de 28 px', () => {
  for (const [view, [width, height]] of Object.entries(VIEWS)) {
    const { containerTotalNum, textObject, imageObject } = layout[view];
    assert.ok(textObject.length >= 1 && textObject.length <= 8, view);
    assert.ok(imageObject.length <= 4, view);
    assert.equal(containerTotalNum, textObject.length + imageObject.length, view);
    const ids = new Set();
    const names = new Set();
    for (const box of textObject) {
      assert.ok(!ids.has(box.containerID) && box.containerID > 0, `${view}: id ${box.containerID}`);
      assert.ok(!names.has(box.containerName), `${view}: nome ${box.containerName}`);
      ids.add(box.containerID);
      names.add(box.containerName);
      assert.ok(box.xPosition + box.width <= width, `${view}/${box.containerName} largura`);
      assert.ok(box.yPosition + box.height <= height, `${view}/${box.containerName} altura`);
      assert.equal(box.height % 28, 0, `${view}/${box.containerName} múltiplo de 28`);
      assert.ok(Buffer.byteLength(box.content, 'utf8') <= 32);
    }
  }
});

test('manifesto: cada container tem ligação e cada ligação acha dado no fixture', () => {
  assert.equal(manifest.layout, 'layout.json');
  assert.equal(manifest.data.interval, manifest.interval.seconds);
  assert.ok(manifest.data.interval >= 60);
  assert.equal(manifest.data.endpoint, manifest.data.request.url);
  assert.equal(manifest.data.request.method, 'GET');
  assert.match(manifest.data.endpoint, /^https:\/\/dylanmaniatakes\.github\.io\//);
  assert.equal(manifest.timer, undefined);
  assert.equal(manifest.endpoint_notif, undefined);
  const names = new Set(Object.values(layout).flatMap((view) => view.textObject.map((box) => box.containerName)));
  assert.deepEqual(new Set(Object.keys(manifest.bindings)), names);
  for (const [name, binding] of Object.entries(manifest.bindings)) {
    const field = binding.from.replace(/^data\./, '');
    const path = manifest.data.responseMap[field];
    assert.ok(path, `responseMap.${field}`);
    assert.equal(typeof pick(fixture.response, path), 'string', `fixture ${path} (${name})`);
    assert.equal(typeof pick(manifest.defaultData.response, path), 'string', `defaultData ${path}`);
  }
});

test('a manchete é cortada por palavras e cabe nas linhas pedidas', () => {
  const long = 'Congresso aprova orçamento de 2027 após acordo de última hora entre governo e oposição sobre emendas e precatórios do próximo ano';
  for (const [lines, width] of [[4, WIDGET.card.width], [2, WIDGET.card.width], [2, WIDGET.expanded.width]]) {
    const fitted = fitLines(long, lines, width);
    assert.ok(measureTextWrap(fitted, width).lineCount <= lines, fitted);
  }
  assert.match(fitLines(long, 2, WIDGET.card.width), /…$/);
  assert.equal(fitLines('Curta', 2, WIDGET.card.width), 'Curta');
  assert.equal(fitLines('  ', 2, WIDGET.card.width), '');
});

test('uma manchete por veículo, na ordem da edição', () => {
  const stories = pickStories(
    [
      { title: 'a', sourceId: 'g1' },
      { title: 'b', sourceId: 'g1' },
      { title: 'c', sourceId: 'folha' },
      { title: '', sourceId: 'uol' },
      { title: 'd', sourceId: 'valor' },
    ],
    3,
  );
  assert.deepEqual(stories.map((story) => story.title), ['a', 'c', 'd']);
});

test('o horário sai em Brasília e ganha a data em outro dia', () => {
  const now = Date.parse('2026-12-08T15:00:00Z');
  assert.equal(stampOf('2026-12-08T13:52:00Z', now), '10:52');
  assert.equal(stampOf('2026-12-07T13:52:00Z', now), '07/12 10:52');
  assert.equal(stampOf('inválido', now), '');
});

test('buildWidget: resposta completa, dentro de 512 bytes por campo, e vazia sem notícias', () => {
  const now = Date.parse('2026-12-08T15:00:00Z');
  const latest = {
    generatedAt: '2026-12-08T14:58:00Z',
    total: 3,
    sources: [{ id: 'g1', short: 'G1' }, { id: 'valor', short: 'Valor' }],
    articles: [
      { title: 'Primeira manchete do dia com bastante texto para precisar de corte no cartão pequeno do painel dos óculos', sourceId: 'g1', publishedAt: '2026-12-08T14:50:00Z' },
      { title: 'Do futuro', sourceId: 'uol', publishedAt: '2026-12-08T16:30:00Z' },
      { title: 'Segunda', sourceId: 'valor', publishedAt: '2026-12-08T14:40:00Z' },
    ],
  };
  const widget = buildWidget(latest, now);
  assert.equal(widget.head, 'ALÉM DOS PONTOS · 11:58');
  assert.equal(widget.card.src1, 'G1 · 11:50');
  assert.equal(widget.card.src2, 'VALOR · 11:40');
  assert.equal(widget.expanded.src3, '');
  assert.equal(widget.expanded.top3, '');
  for (const path of Object.values(manifest.data.responseMap)) {
    const value = pick(widget, path);
    assert.equal(typeof value, 'string', path);
    assert.ok(Buffer.byteLength(value, 'utf8') <= 512, path);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(widget)) < 256 * 1024);
  const empty = buildWidget({ articles: [] }, now);
  assert.equal(empty.card.top1, 'Sem notícias agora');
  assert.equal(empty.card.src1, '');
});
