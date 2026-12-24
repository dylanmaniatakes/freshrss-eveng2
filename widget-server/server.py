#!/usr/bin/env python3
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = '/srv/farol-data'


def fetch(url, headers=None, data=None, timeout=12):
    req = urllib.request.Request(url, data=data, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', 'replace')


def base_url(raw):
    clean = (raw or '').strip().rstrip('/')
    if not clean:
        return ''
    if clean.endswith('/greader.php'):
        return clean
    return clean + '/api/greader.php'


def authorize(base, user, auth):
    if '/' in auth:
        return 'GoogleLogin auth=' + auth
    body = urllib.parse.urlencode({'Email': user, 'Passwd': auth}).encode()
    text = fetch(base + '/accounts/ClientLogin', {'Content-Type': 'application/x-www-form-urlencoded'}, body)
    m = re.search(r'^(?:SID|Auth)=(.+)$', text, re.M)
    if not m:
        raise ValueError('login failed')
    return 'GoogleLogin auth=' + m.group(1).strip()


def strip_html(value):
    value = re.sub(r'<(script|style)[\s\S]*?</\1>', ' ', value or '', flags=re.I)
    value = re.sub(r'<[^>]+>', ' ', value)
    value = html.unescape(value)
    return re.sub(r'\s+', ' ', value).strip()


def widget_for(url, user, auth):
    base = base_url(url)
    if not base or not auth:
        raise ValueError('Missing FreshRSS configuration')
    authorization = authorize(base, user or '', auth)
    headers = {'Authorization': authorization, 'Accept': 'application/json'}
    sub_data = json.loads(fetch(base + '/reader/api/0/subscription/list?output=json', headers))
    stream_data = json.loads(fetch(base + '/reader/api/0/stream/contents/user/-/state/com.google/reading-list?n=60&output=json', headers))
    titles = {}
    for sub in sub_data.get('subscriptions', []):
        titles[sub.get('id')] = sub.get('title') or sub.get('id') or 'Feed'
    items = []
    seen_hosts = set()
    for item in stream_data.get('items', []):
        origin = item.get('origin') or {}
        title = strip_html(item.get('title') or '')
        links = item.get('canonical') or item.get('alternate') or []
        link = links[0].get('href') if links else ''
        if not title or not link:
            continue
        try:
            host = urllib.parse.urlparse(link).hostname or ''
            host = host[4:] if host.startswith('www.') else host
        except Exception:
            host = ''
        if host and host in seen_hosts:
            continue
        if host:
            seen_hosts.add(host)
        source = titles.get(origin.get('streamId')) or origin.get('title') or host or 'FreshRSS'
        published = item.get('published')
        stamp = ''
        if published:
            try:
                stamp = time.strftime('%H:%M', time.localtime(published))
            except Exception:
                stamp = ''
        items.append({'title': title, 'source': source, 'stamp': stamp, 'host': host})
        if len(items) >= 3:
            break
    if not items:
        items = [{'title': 'No news right now', 'source': 'FreshRSS', 'stamp': '', 'host': ''}]

    def label(entry):
        return (' · '.join(x for x in [entry['source'].upper()[:24], entry['stamp']] if x))[:40]

    def cut(text, limit=120):
        text = text.strip()
        return text if len(text) <= limit else text[:limit - 1].rstrip() + '…'

    first = items[0]
    second = items[1] if len(items) > 1 else None
    third = items[2] if len(items) > 2 else None
    now = time.strftime('%H:%M')
    return {
        'generatedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'head': f'FAROL CUSTOM · {now}',
        'total': f"{stream_data.get('total_items', len(stream_data.get('items', [])))} stories",
        'card': {
            'src1': label(first), 'top1': cut(first['title']),
            'src2': label(second) if second else '', 'top2': cut(second['title']) if second else '',
        },
        'expanded': {
            'src1': label(first), 'top1': cut(first['title']),
            'src2': label(second) if second else '', 'top2': cut(second['title']) if second else '',
            'src3': label(third) if third else '', 'top3': cut(third['title']) if third else '',
        },
    }


def extract_article(url):
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ('http', 'https'):
        raise ValueError('Invalid URL')
    req = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
    })
    with urllib.request.urlopen(req, timeout=15) as r:
        raw = r.read().decode(r.headers.get_content_charset() or 'utf-8', 'replace')
    raw = re.sub(r'<(script|style|noscript|svg)[\s\S]*?</\1>', ' ', raw, flags=re.I)
    article = re.search(r'<article\b[\s\S]*?</article>', raw, flags=re.I)
    chunk = article.group(0) if article else raw
    paragraphs = []
    for match in re.finditer(r'<p\b[^>]*>([\s\S]*?)</p>', chunk, flags=re.I):
        text = html.unescape(re.sub(r'<[^>]+>', ' ', match.group(1)))
        text = re.sub(r'\s+', ' ', text).strip()
        if len(text) >= 35:
            paragraphs.append(text)
    content = '\n\n'.join(paragraphs)
    if len(content) < 200:
        content = html.unescape(re.sub(r'<[^>]+>', '\n', chunk))
        content = re.sub(r'\n\s*\n+', '\n\n', content)
        content = re.sub(r'[ \t]+', ' ', content).strip()
    return content[:12000]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == '/article':
            params = urllib.parse.parse_qs(parsed.query)
            try:
                content = extract_article(params.get('url', [''])[0])
                body = json.dumps({'content': content, 'full': len(content) > 450}, ensure_ascii=False).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                body = json.dumps({'error': str(exc)[:160]}).encode('utf-8')
                self.send_response(502)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            return
        if parsed.path == '/widget':
            params = urllib.parse.parse_qs(parsed.query)
            try:
                payload = widget_for(
                    params.get('url', [''])[0],
                    params.get('user', [''])[0],
                    params.get('auth', [''])[0],
                )
                body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                body = json.dumps({'error': str(exc)[:160]}).encode('utf-8')
                self.send_response(502)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            return
        super().do_GET()


if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', 8899), Handler).serve_forever()
