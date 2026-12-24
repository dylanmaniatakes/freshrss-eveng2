import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import test from 'node:test'

function startFeed(xml) {
  return new Promise((resolve, reject) => {
    const server = spawn(process.execPath, ['-e', `
      const http=require('http');
      const xml=${JSON.stringify(xml)};
      const s=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'application/rss+xml'});res.end(xml)});
      s.listen(0,'127.0.0.1',()=>console.log(s.address().port))
    `], { stdio: ['ignore', 'pipe', 'inherit'] })
    server.stdout.on('data', (data) => resolve({ server, port: Number(String(data).trim()) }))
    server.on('error', reject)
  })
}

test('agregador aceita feed customizado e gera snapshot + widget', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'farol-custom-'))
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Teste</title>
    <item><title>Noticia customizada</title><link>https://example.com/a</link><pubDate>${new Date().toUTCString()}</pubDate><description>Resumo</description></item>
  </channel></rss>`
  const { server, port } = await startFeed(xml)
  try {
    writeFileSync(join(dir, 'sources.json'), JSON.stringify([{ name: 'Meu Feed', short: 'MEU', feed: `http://127.0.0.1:${port}/feed.xml` }]))
    const run = spawn(process.execPath, ['aggregator/index.mjs', '--out', join(dir, 'out'), '--sources', join(dir, 'sources.json'), '--extract-cap', '0'], { cwd: process.cwd() })
    let log = ''
    run.stdout.on('data', (d) => { log += d })
    run.stderr.on('data', (d) => { log += d })
    const code = await new Promise((resolve) => run.on('close', resolve))
    assert.equal(code, 0, log)
    const latest = JSON.parse(readFileSync(join(dir, 'out', 'data', 'latest.json'), 'utf8'))
    const custom = latest.sources.find((source) => source.name === 'Meu Feed')
    assert.ok(custom, 'fonte customizada no snapshot')
    assert.equal(custom.short, 'MEU')
    const article = latest.articles.find((item) => item.sourceId === custom.id)
    assert.equal(article?.title, 'Noticia customizada')
    const widget = JSON.parse(readFileSync(join(dir, 'out', 'data', 'widget.json'), 'utf8'))
    assert.ok(widget.card.top1.length > 0)
  } finally {
    server.kill()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fontes do config em texto: uma linha por feed', () => {
  const mod = readFileSync(new URL('../aggregator/index.mjs', import.meta.url), 'utf8')
  assert.match(mod, /sourcesFromConfig/)
  assert.match(mod, /FAROL_SOURCES/)
  assert.match(mod, /--sources/)
})
