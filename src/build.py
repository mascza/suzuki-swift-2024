#!/usr/bin/env python3
"""Build zabriskie.fyi into ../site from the page sources in ./content and ./site.json.

    python3 src/build.py

Page sources are HTML fragments. Each starts with a comment holding its settings as JSON:

    <!--meta {"slug": "speakers", "kind": "chapter", "num": 1, ...} -->

Shorthands that the build expands inside a page:
    {{M}} {{R}} {{T}} {{U}} {{I}}         source tags
    [[slug#id]] / [[slug#id|text]]      link to a section of another page ("section 3.2")
    [[#id]] / [[#id|text]]              link to a section of this page
    [[slug]] / [[slug|text]]            link to a chapter ("chapter 3, Spare-wheel well damping")
    {{dl:files/x.pdf|Label}}            download button with format and size
    {{model:assets/x.glb|Title|alt text|camera orbit}}   3D viewer, loaded on request
    {{youtube:ID|start seconds|title|note}}              video, loaded on request
    {{gallery:trip}}                    photo gallery from site.json
Only <h2 id="..."> headings are numbered and listed under "On this page".
<figure class="fig"> captions get "Fig. N.k".
"""
import hashlib
import html
import json
import os
import re
import sys
from datetime import date

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(ROOT)
SITE = os.path.join(REPO, 'site')
CFG = json.load(open(os.path.join(ROOT, 'site.json'), encoding='utf-8'))
DOMAIN = CFG['domain'].rstrip('/')
TAGS = {
    'M': 'Manufacturer document', 'R': 'Retailer listing', 'T': 'Magazine or press test',
    'U': 'Owner or shop report', 'I': 'Our calculation or inference',
}
esc = lambda s: html.escape(str(s), quote=True)


def file_hash(rel):
    with open(os.path.join(SITE, rel.lstrip('/')), 'rb') as fh:
        return hashlib.md5(fh.read()).hexdigest()[:10]


def human_size(n):
    for unit in ('B', 'kB', 'MB', 'GB'):
        if n < 1000 or unit == 'GB':
            return f'{n:.0f} {unit}' if unit in ('B', 'kB') else f'{n:.1f} {unit}'
        n /= 1000


def fmt_of(path):
    ext = path.rsplit('.', 1)[-1].lower()
    return {'pdf': 'PDF', 'stl': 'STL', 'scad': 'SCAD', 'glb': 'GLB', 'svg': 'SVG', 'png': 'PNG', 'jpg': 'JPG'}.get(ext, ext.upper())


def size_of(path):
    return os.path.getsize(os.path.join(SITE, path.lstrip('/')))


# ---------------------------------------------------------------- load pages
def load_pages():
    pages = []
    for name in sorted(os.listdir(os.path.join(ROOT, 'content'))):
        if not name.endswith('.html'):
            continue
        raw = open(os.path.join(ROOT, 'content', name), encoding='utf-8').read()
        m = re.match(r'\s*<!--meta\s*(\{.*?\})\s*-->\s*', raw, re.S)
        if not m:
            sys.exit(f'{name}: missing meta block')
        meta = json.loads(m.group(1))
        meta['body'] = raw[m.end():]
        meta['src'] = name
        pages.append(meta)
    return pages


PAGES = load_pages()
CHAPTERS = sorted([p for p in PAGES if p['kind'] == 'chapter'], key=lambda p: p['num'])
BY_SLUG = {p['slug']: p for p in PAGES}


def url_of(page):
    if page['slug'] == 'home':
        return '/'
    if page['slug'] == '404':
        return '/404.html'
    return f"/{page['slug']}/"


def color_vars(page):
    n = page.get('num')
    if not n:
        return ''
    return f'--c: var(--s{n}); --ci: var(--s{n}-ink);'


# ---------------------------------------------------------------- headings
H2_RE = re.compile(r'<h2 id="([^"]+)"([^>]*)>(.*?)</h2>', re.S)


def collect_sections(page):
    """List (id, plain title, number) for numbered h2s."""
    secs = []
    for i, m in enumerate(H2_RE.finditer(page['body']), 1):
        title = re.sub(r'<[^>]+>', '', m.group(3)).strip()
        num = f"{page['num']}.{i}" if page.get('num') else ''
        secs.append({'id': m.group(1), 'title': html.unescape(title), 'num': num, 'html': m.group(3).strip()})
    page['sections'] = secs
    page['section_by_id'] = {s['id']: s for s in secs}
    # h3 ids can be linked too; they take the number of the h2 above them
    parent = None
    for m in re.finditer(r'<h([23]) id="([^"]+)"[^>]*>(.*?)</h\1>', page['body'], re.S):
        if m.group(1) == '2':
            parent = page['section_by_id'].get(m.group(2))
        elif m.group(2) not in page['section_by_id']:
            title = html.unescape(re.sub(r'<[^>]+>', '', m.group(3)).strip())
            page['section_by_id'][m.group(2)] = {'id': m.group(2), 'title': title, 'num': parent['num'] if parent else '', 'sub': True}


for p in PAGES:
    collect_sections(p)


# ---------------------------------------------------------------- shorthands
def expand(page, body):
    body = body.replace('{{turnstile}}', CFG['turnstileSiteKey'])
    body = re.sub(r'\{\{v:([^}]+)\}\}', lambda m: f'{m.group(1)}?v={file_hash(m.group(1))}', body)

    def tag(m):
        k = m.group(1)
        return f'<span class="tag" title="{TAGS[k]}">{k}</span>'
    body = re.sub(r'\{\{([MRTUI])\}\}', tag, body)

    def xref(m):
        target, text = m.group(1), m.group(2)
        if target.startswith('#'):
            dest, sid = page, target[1:]
        elif '#' in target:
            slug, sid = target.split('#', 1)
            dest = BY_SLUG.get(slug)
        else:
            dest, sid = BY_SLUG.get(target), None
        if not dest:
            sys.exit(f"{page['src']}: unknown xref {target}")
        if sid:
            sec = dest['section_by_id'].get(sid)
            if not sec and not text:
                sys.exit(f"{page['src']}: unknown section {target}")
            label = text or (f"section {sec['num']}" if sec and sec['num'] else (sec['title'] if sec else sid))
            href = (url_of(dest) if dest is not page else '') + f'#{sid}'
        else:
            label = text or (f"chapter {dest['num']}, {dest['nav']}" if dest.get('num') else dest['nav'])
            href = url_of(dest)
        return f'<a href="{href}">{label}</a>'
    body = re.sub(r'\[\[([^\]|]+)(?:\|([^\]]+))?\]\]', xref, body)

    def dl(m):
        path, label = m.group(1), m.group(2)
        cls = 'btn'
        if label.startswith('~'):
            cls, label = 'btn ghost', label[1:]
        meta = f'{fmt_of(path)}, {human_size(size_of(path))}'
        return (f'<a class="{cls}" href="/{path}" download>{ICON_DL}{label} '
                f'<span class="meta">({meta})</span></a>')
    body = re.sub(r'\{\{dl:([^|}]+)\|([^}]+)\}\}', dl, body)

    def model(m):
        parts = m.group(1).split('|')
        path, title, alt = parts[0], parts[1], parts[2]
        orbit = parts[3] if len(parts) > 3 else ''
        poster = parts[4] if len(parts) > 4 else ''
        orbit_attr = f' data-orbit="{esc(orbit)}"' if orbit else ''
        pimg = ''
        if poster:
            from PIL import Image as _I
            pw, ph = _I.open(os.path.join(SITE, poster)).size
            pimg = f'<img class="poster" src="/{poster}" width="{pw}" height="{ph}" loading="lazy" decoding="async" alt="">'
        return (f'<div class="viewer"><div class="viewer-head"><b>{title}</b>'
                f'<span class="muted small">{fmt_of(path)}, {human_size(size_of(path))}. Loads when you press the button; then drag to turn, scroll or pinch to zoom.</span></div>'
                f'<div class="viewer-stage">{pimg}<button class="btn" type="button" data-model="/{path}" data-alt="{esc(alt)}"{orbit_attr}>'
                f'{ICON_CUBE}Turn it in 3D</button></div></div>')
    body = re.sub(r'\{\{model:([^}]+)\}\}', model, body)

    def youtube(m):
        vid, start, title, note = m.group(1).split('|')
        return (f'<div class="video-wrap"><div class="video" id="video-{vid}">'
                f'<button class="video-start" type="button" data-youtube="{vid}" data-start="{start}" data-title="{esc(title)}">'
                f'<span class="play">{ICON_PLAY}</span><span class="v-title">{title}</span>'
                f'<span class="v-note">{note}</span></button></div></div>')
    body = re.sub(r'\{\{youtube:([^}]+)\}\}', youtube, body)

    def gallery(m):
        items = CFG['galleries'][m.group(1)]
        out = ['<div class="gallery" data-gallery>']
        for it in items:
            out.append(
                f'<figure><a href="/{it["full"]}" data-caption="{esc(it["caption"])}">'
                f'<img src="/{it["thumb"]}" width="640" height="480" loading="lazy" decoding="async" alt="{esc(it["alt"])}"></a>'
                f'<figcaption>{it["caption"]}</figcaption></figure>')
        out.append('</div>')
        return ''.join(out)
    body = re.sub(r'\{\{gallery:([^}]+)\}\}', gallery, body)

    # number the h2s and give every heading with an id a link to itself
    counter = {'i': 0}

    def h2(m):
        sid, attrs, inner = m.group(1), m.group(2), m.group(3)
        sec = page['section_by_id'].get(sid)
        num = f'<span class="secno">{sec["num"]}</span>' if sec and sec['num'] else ''
        return f'<h2 id="{sid}"{attrs}>{num}{inner.strip()}<a class="anchor" href="#{sid}" aria-label="Link to this section">#</a></h2>'
    body = H2_RE.sub(h2, body)
    body = re.sub(r'<h3 id="([^"]+)"([^>]*)>(.*?)</h3>',
                  lambda m: f'<h3 id="{m.group(1)}"{m.group(2)}>{m.group(3).strip()}<a class="anchor" href="#{m.group(1)}" aria-label="Link to this section">#</a></h3>',
                  body, flags=re.S)

    # figure numbers
    fig = {'i': 0}

    def figcap(m):
        fig['i'] += 1
        n = f"{page['num']}.{fig['i']}" if page.get('num') else str(fig['i'])
        return f'{m.group(1)}<figcaption><span class="fig-no">Fig. {n}</span>'
    body = re.sub(r'(<figure class="fig"[^>]*>(?:(?!</figure>).)*?)<figcaption>', figcap, body, flags=re.S)
    return body


ICON_DL = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14.5V16h12v-1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
ICON_CUBE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6L10 2.5Zm0 0v15M3.5 6 10 9.5 16.5 6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>'
ICON_PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5v13l11-6.5L5 3.5Z" fill="currentColor"/></svg>'
ICON_SEARCH = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'


# ---------------------------------------------------------------- chrome
CSS = '/assets/css/site.css'
JS = '/assets/js/site.js'


def head(page, body_text_for_desc=''):
    title = page.get('title') or page['h1']
    if page['slug'] != 'home':
        title = f"{title} | zabriskie.fyi"
    desc = page['description']
    canonical = DOMAIN + url_of(page) if page['slug'] != '404' else None
    og_type = 'website' if page['slug'] == 'home' else 'article'
    image = DOMAIN + '/assets/img/og-card.jpg'
    ld = json_ld(page)
    extra = page.get('head_extra', '')
    lines = [
        '<!doctype html>', '<html lang="en">', '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f'<title>{esc(title)}</title>',
        f'<meta name="description" content="{esc(desc)}">',
    ]
    if canonical:
        lines.append(f'<link rel="canonical" href="{canonical}">')
    else:
        lines.append('<meta name="robots" content="noindex">')
    lines += [
        '<meta name="theme-color" content="#fcfbf9" media="(prefers-color-scheme: light)">',
        '<meta name="theme-color" content="#1b1917" media="(prefers-color-scheme: dark)">',
        f'<meta property="og:type" content="{og_type}">',
        '<meta property="og:site_name" content="zabriskie.fyi">',
        f'<meta property="og:title" content="{esc(page.get("og_title") or page["h1"])}">',
        f'<meta property="og:description" content="{esc(desc)}">',
    ]
    if canonical:
        lines.append(f'<meta property="og:url" content="{canonical}">')
    lines += [
        f'<meta property="og:image" content="{image}">',
        '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
        '<meta name="twitter:card" content="summary_large_image">',
        '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
        '<link rel="icon" href="/favicon.png" type="image/png" sizes="64x64">',
        '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
        '<link rel="preload" href="/assets/fonts/barlow-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>',
        '<link rel="preload" href="/assets/fonts/barlow-semi-condensed-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>',
        f'<link rel="stylesheet" href="{CSS}?v={file_hash(CSS)}">',
        f'<script src="{JS}?v={file_hash(JS)}" defer></script>',
    ]
    if extra:
        lines.append(extra)
    if ld:
        lines.append('<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(',', ':')) + '</script>')
    lines.append('</head>')
    return '\n'.join(lines)


CAR = {
    '@type': 'Car', 'name': 'Suzuki Swift (2024 onwards)', 'brand': {'@type': 'Brand', 'name': 'Suzuki'}, 'model': 'Swift',
    'vehicleModelDate': '2024',
    'alternateName': ['Suzuki Swift UZ', 'SWIFT VI (ZC, ZD)', 'ZCEDS', 'ZDEDS', 'ZCDDS', 'ZDDDS', 'Swift Hybrid',
                      'Suzuki Swift 1.2 Dualjet Hybrid', 'スイフト 5代目'],
}
AUTHOR = {'@type': 'Person', 'name': 'mascza', 'url': 'https://github.com/mascza'}


def json_ld(page):
    if page['slug'] == '404':
        return None
    url = DOMAIN + url_of(page)
    if page['slug'] == 'home':
        return {
            '@context': 'https://schema.org', '@type': 'WebSite', 'name': 'zabriskie.fyi',
            'alternateName': 'Suzuki Swift 2024+ workshop notes', 'url': url, 'inLanguage': 'en',
            'description': page['description'], 'author': AUTHOR, 'about': CAR,
        }
    crumbs = {'@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'zabriskie.fyi', 'item': DOMAIN + '/'},
        {'@type': 'ListItem', 'position': 2, 'name': page['nav'], 'item': url}]}
    graph = [crumbs]
    if page['kind'] == 'chapter':
        graph.append({
            '@type': 'TechArticle', 'headline': page['h1'], 'description': page['description'], 'url': url,
            'inLanguage': 'en', 'dateModified': CFG['updated'], 'author': AUTHOR, 'about': CAR,
            'image': [DOMAIN + '/' + i for i in page.get('images', [])] or [DOMAIN + '/assets/img/og-card.jpg'],
        })
    if page['slug'] == 'faq':
        graph.append({'@type': 'FAQPage', 'mainEntity': [
            {'@type': 'Question', 'name': q['q'], 'acceptedAnswer': {'@type': 'Answer', 'text': re.sub(r'<[^>]+>', '', expand_inline(q['a']))}}
            for q in CFG['faq']]})
    return {'@context': 'https://schema.org', '@graph': graph}


def expand_inline(s):
    """Shorthands in site.json text (faq answers, update notes), outside of any page."""
    return expand({'num': None, 'section_by_id': {}, 'src': 'site.json'}, s)


def topbar(page):
    links = []
    for slug, label in (('downloads', 'Downloads'), ('faq', 'FAQ'), ('contact', 'Contact')):
        cur = ' aria-current="page"' if page['slug'] == slug else ''
        links.append(f'<a href="/{slug}/"{cur}>{label}</a>')
    return f'''<a class="skip" href="#main">Skip to content</a>
<aside class="ukraine" aria-label="Support Ukraine"><p><span class="flag" aria-hidden="true"></span><span class="long">{CFG["donate_short"]}</span><span class="short">{CFG["donate_mobile"]}</span></p></aside>
<header class="topbar">
  <div class="topbar-in">
    <button class="menu-btn" type="button" aria-controls="chapters" aria-expanded="false"><span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>Chapters</button>
    <a class="brand" href="/" aria-label="zabriskie.fyi home"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="brand-text"><span class="brand-name">zabriskie.fyi</span><span class="brand-sub">Suzuki Swift 2024+ workshop notes</span></span></a>
    <button class="search-toggle" type="button" aria-label="Search the notes" aria-controls="q">{ICON_SEARCH}</button>
    <div class="search" role="search">
      {ICON_SEARCH}
      <label class="visually-hidden" for="q">Search the notes</label>
      <input id="q" type="search" placeholder="Search the notes" autocomplete="off" spellcheck="false" aria-controls="search-results" aria-expanded="false">
      <kbd aria-hidden="true">/</kbd>
      <div class="search-results" id="search-results" role="listbox" hidden></div>
      <button class="search-close" type="button" aria-label="Close search">Close</button>
    </div>
    <nav class="toplinks" aria-label="Site">{"".join(links)}</nav>
  </div>
</header>'''


def strata_nav(page):
    items = []
    for ch in CHAPTERS:
        cur = ch is page
        cls = ' class="current"' if cur else ''
        aria = ' aria-current="page"' if cur else ''
        sub = ''
        if cur and ch['sections']:
            sub = '<ol class="sections">' + ''.join(
                f'<li><a href="#{s["id"]}" data-spy="{s["id"]}">{s["num"]} {esc(s["title"])}</a></li>' for s in ch['sections']) + '</ol>'
        items.append(f'<li{cls} style="{color_vars(ch)}"><a class="layer" href="{url_of(ch)}"{aria}>'
                     f'<span class="band" aria-hidden="true"></span><span class="num">{ch["num"]}</span>'
                     f'<span class="name">{esc(ch["nav"])}</span></a>{sub}</li>')
    more = []
    for slug, label in (('faq', 'Quick answers'), ('downloads', 'Downloads'), ('sources', 'Sources'), ('contact', 'Contact')):
        cur = ' aria-current="page"' if page['slug'] == slug else ''
        more.append(f'<a href="/{slug}/"{cur}>{label}</a>')
    return (f'<nav class="strata" id="chapters" aria-label="Chapters">'
            f'<div style="display:flex;justify-content:space-between;align-items:center"><p class="strata-title">Chapters</p>'
            f'<button class="btn ghost strata-close" type="button" data-close-drawer>Close</button></div>'
            f'<ol>{"".join(items)}</ol><div class="more"><a href="/">Overview</a>{"".join(more)}</div></nav>')


def onpage(page):
    if not page['sections']:
        return ''
    lis = ''.join(f'<li><a href="#{s["id"]}" data-spy="{s["id"]}">{esc(s["title"])}</a></li>' for s in page['sections'])
    return (f'<aside class="onpage" aria-label="On this page" style="{color_vars(page)}"><h2>On this page</h2><ol>{lis}</ol>'
            f'<a class="back-top" href="#main">Back to top</a></aside>')


def pager(page):
    i = CHAPTERS.index(page)
    out = ['<nav class="pager" aria-label="Chapters">']
    if i > 0:
        p = CHAPTERS[i - 1]
        out.append(f'<a class="prev" href="{url_of(p)}" style="{color_vars(p)}"><span class="band"></span><span><small>Previous: chapter {p["num"]}</small><span class="t">{esc(p["nav"])}</span></span></a>')
    else:
        out.append('<span></span>')
    if i < len(CHAPTERS) - 1:
        n = CHAPTERS[i + 1]
        out.append(f'<a class="next" href="{url_of(n)}" style="{color_vars(n)}"><span><small>Next: chapter {n["num"]}</small><span class="t">{esc(n["nav"])}</span></span><span class="band"></span></a>')
    out.append('</nav>')
    return ''.join(out)


def footer():
    strata = ''.join(f'<i style="background:var(--s{i})"></i>' for i in range(1, 9))
    chapters = ''.join(f'<li><a href="{url_of(c)}">{c["num"]}. {esc(c["nav"])}</a></li>' for c in CHAPTERS)
    return f'''<footer class="site">
  <div class="footer-strata" aria-hidden="true">{strata}</div>
  <div class="in">
    <div>
      <h2>zabriskie.fyi</h2>
      <p>{CFG["footer_about"]}</p>
      <p>Last updated {human_date(CFG["updated"])}. <a href="/contact/">Send a correction or a measurement</a>, or <a href="{CFG["repo"]}/issues">open an issue on GitHub</a>.</p>
      <p class="small muted">{CFG["footer_licence"]}</p>
    </div>
    <div><h2>Chapters</h2><ul>{chapters}</ul></div>
    <div><h2>More</h2><ul>
      <li><a href="/faq/">Quick answers</a></li><li><a href="/downloads/">Downloads</a></li><li><a href="/sources/">Sources</a></li>
      <li><a href="/contact/">Contact</a></li><li><a href="{CFG["repo"]}">Source on GitHub</a></li>
      <li><a href="https://savelife.in.ua/en/">Donate: Come Back Alive</a></li></ul></div>
  </div>
</footer>'''


def human_date(iso):
    d = date.fromisoformat(iso)
    return f'{d.day} {d.strftime("%B")} {d.year}'


# ---------------------------------------------------------------- page bodies
def render_chapter(page):
    body = expand(page, page['body'])
    total = len(CHAPTERS)
    lede = f'<p class="lede">{page["lede"]}</p>' if page.get('lede') else ''
    legend = ('<p class="legend">Source tags: ' + ', '.join(
        f'<span class="tag">{k}</span> {v.lower() if k != "I" else v.lower()}' for k, v in TAGS.items()) + '.</p>')
    main = f'''<main id="main" class="content" style="{color_vars(page)}">
<header class="chapter-head"><div class="chapter-no" aria-hidden="true">{page["num"]}</div><h1>{page["h1"]}</h1><p class="of">Chapter {page["num"]} of {total}</p></header>
{lede}
{body}
{legend}
{pager(page)}
</main>'''
    return main


def render_page(page):
    body = expand(page, page['body'])
    lede = f'<p class="lede">{page["lede"]}</p>' if page.get('lede') else ''
    return f'''<main id="main" class="content">
<header class="chapter-head" style="grid-template-columns:1fr"><h1>{page["h1"]}</h1></header>
{lede}
{body}
</main>'''


def render(page):
    if page['slug'] == 'home':
        inner = render_home(page)
        shell = f'<div class="home-wrap">{inner}</div>'
    else:
        mainhtml = render_chapter(page) if page['kind'] == 'chapter' else render_page(page)
        side = strata_nav(page)
        op = onpage(page) if page['kind'] == 'chapter' else ''
        cls = 'shell' + ('' if op else ' no-onpage')
        shell = f'<div class="{cls}">{side}{mainhtml}{op}</div>'
    doc = f'''{head(page)}
<body class="kind-{page["kind"]} page-{page["slug"].replace('404','notfound')}">
{topbar(page)}
{shell}
{footer()}
</body>
</html>
'''
    return doc


# ---------------------------------------------------------------- home
def render_home(page):
    codes = ''.join(f'<li>{c}</li>' for c in CFG['codes'])
    column = []
    for ch in CHAPTERS:
        column.append(
            f'<li style="{color_vars(ch)}"><a href="{url_of(ch)}"><span class="bed" aria-hidden="true"><span class="n">{ch["num"]}</span></span>'
            f'<span class="txt"><h3>{esc(ch["nav"])}</h3><p>{ch["card"]}</p>'
            f'<span class="inside">{" / ".join(esc(s["title"]) for s in ch["sections"][:5])}</span></span></a></li>')
    dls = ''.join(dl_card(d) for d in CFG['downloads'] if d.get('home'))
    qas = ''.join(f'<h3>{esc(q["q"])}</h3><p>{expand_inline(q["a"])}</p>' for q in CFG['faq'] if q.get('home'))
    updates = ''.join(f'<li><time datetime="{u["date"]}">{human_date(u["date"])}</time><span>{expand_inline(u["text"])}</span></li>' for u in CFG['updates'])
    body = expand(page, page['body'])
    return f'''<main id="main">
<section class="hero">
  <div>
    <h1>{page["h1"]}</h1>
    <p class="lede">{page["lede"]}</p>
    <ul class="codes" aria-label="Names and codes these notes apply to">{codes}</ul>
    <div class="actions"><a class="btn" href="/speakers/">Start with chapter 1</a><a class="btn ghost" href="/downloads/">{ICON_DL}Templates and 3D files</a></div>
  </div>
  <figure class="hero-photo">
    <img src="/assets/img/hero-1200.jpg" srcset="/assets/img/hero-700.jpg 700w, /assets/img/hero-1200.jpg 1200w" sizes="(max-width: 960px) 100vw, 40vw" width="1200" height="1380" alt="The author's 2025 Suzuki Swift 1.2 Dualjet Hybrid from behind, parked on a gravel track under trees at golden hour" fetchpriority="high">
    <figcaption>The car these notes come from: a 2025 Swift 1.2 Dualjet Hybrid, EU spec, on the road trip of <a href="/road-trip/">chapter 5</a>.</figcaption>
  </figure>
</section>
<section aria-labelledby="col-h">
  <div class="column-head"><h2 id="col-h">The chapters</h2><p>Each layer is one job on the car, from the doors down to the codes on the paperwork.</p></div>
  <ol class="column">{"".join(column)}</ol>
</section>
<section class="home-grid">
  <div>
    <h2>Downloads</h2>
    <div class="dl-list">{dls}</div>
    <p><a href="/downloads/">All downloads</a></p>
  </div>
  <div class="qa">
    <h2>Quick answers</h2>
    {qas}
    <p style="margin-top:1rem"><a href="/faq/">All quick answers</a></p>
  </div>
</section>
<section class="home-grid">
  <div>
    <h2>Updates</h2>
    <ul class="updates">{updates}</ul>
  </div>
  <div>
    {body}
  </div>
</section>
<section class="donate" aria-labelledby="don-h"><span class="flag" aria-hidden="true"></span><div><h2 id="don-h">If this helped</h2><p>{CFG["donate_long"]}</p></div></section>
</main>'''


def dl_card(d):
    ch = BY_SLUG.get(d.get('chapter'))
    style = color_vars(ch) if ch else ''
    where = f' From <a href="{url_of(ch)}">chapter {ch["num"]}</a>.' if ch else ''
    return (f'<div class="dl" style="{style}"><span class="fmt" aria-hidden="true">{fmt_of(d["file"])}</span>'
            f'<div><h3>{d["title"]}</h3><p>{d["desc"]}{where}</p></div>'
            f'<a class="btn" href="/{d["file"]}" download>{ICON_DL}Download <span class="meta">({fmt_of(d["file"])}, {human_size(size_of(d["file"]))})</span></a></div>')


# ---------------------------------------------------------------- generated page parts
def downloads_body():
    groups = []
    for ch in CHAPTERS:
        items = [d for d in CFG['downloads'] if d.get('chapter') == ch['slug']]
        if not items:
            continue
        groups.append(f'<h2 id="{ch["slug"]}">{esc(ch["nav"])}</h2><div class="dl-list">' + ''.join(dl_card(d) for d in items) + '</div>')
    return ''.join(groups)


def sources_body():
    out = []
    for ch in CHAPTERS:
        m = re.search(r'<section class="sources">\s*<h2[^>]*>.*?</h2>(.*?)</section>', ch['body'], re.S)
        if m:
            out.append(f'<h2 id="{ch["slug"]}">{ch["num"]}. {esc(ch["nav"])}</h2>{m.group(1)}')
    return ''.join(out)


def faq_body():
    out = []
    for ch in CHAPTERS:
        qs = [q for q in CFG['faq'] if q['chapter'] == ch['slug']]
        if not qs:
            continue
        items = ''.join(f'<details id="{q["id"]}"><summary>{esc(q["q"])}</summary><div class="a"><p>{q["a"]}</p></div></details>' for q in qs)
        out.append(f'<section class="faq-group" style="{color_vars(ch)}"><h2 id="{ch["slug"]}"><span class="sw" aria-hidden="true"></span>{esc(ch["nav"])}</h2><div class="faq-list">{items}</div></section>')
    return ''.join(out)


for p in PAGES:
    if p['slug'] == 'downloads':
        p['body'] = p['body'].replace('{{downloads}}', downloads_body())
    if p['slug'] == 'sources':
        p['body'] = p['body'].replace('{{sources}}', sources_body())
    if p['slug'] == 'faq':
        p['body'] = p['body'].replace('{{faq}}', faq_body())
# ---------------------------------------------------------------- search index
def plain(s):
    s = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', s, flags=re.S)
    s = re.sub(r'<section class="sources">.*?</section>', ' ', s, flags=re.S)
    s = re.sub(r'<p class="legend">.*?</p>', ' ', s, flags=re.S)
    s = re.sub(r'<span class="tag"[^>]*>[A-Z]</span>', '', s)
    s = re.sub(r'<a class="anchor"[^>]*>#</a>', '', s)
    s = re.sub(r'</?(p|li|ul|ol|tr|td|th|h[1-6]|div|section|figure|figcaption|table|thead|tbody|br|details|summary)\b[^>]*>', ' ', s)
    s = re.sub(r'<[^>]+>', '', s)
    s = html.unescape(s)
    return re.sub(r'\s+', ' ', s).strip()


def search_index():
    idx = []
    for p in PAGES:
        if p['slug'] in ('404',):
            continue
        body = expand(p, p['body']) if p['slug'] != 'home' else ''
        base = url_of(p)
        c = p.get('num') or 0
        title = p['nav'] if p['slug'] != 'home' else 'Overview'
        intro = plain((p.get('lede') or '') + ' ' + re.split(r'<h2 id=', body)[0] if body else p.get('lede', ''))
        idx.append({'u': base, 't': p['h1'] if p['slug'] != 'home' else 'Overview', 'p': title, 'c': c, 'x': intro[:700]})
        parts = re.split(r'(?=<h2 id=")', body)
        for part in parts[1:]:
            m = re.match(r'<h2 id="([^"]+)"[^>]*>(.*?)</h2>', part, re.S)
            if not m:
                continue
            sid = m.group(1)
            t = plain(m.group(2)).rstrip('#').strip()
            x = plain(part[m.end():])
            idx.append({'u': f'{base}#{sid}', 't': t, 'p': title, 'c': c, 'x': x[:1600]})
    for q in CFG['faq']:
        idx.append({'u': f'/faq/#{q["id"]}', 't': q['q'], 'p': 'Quick answers', 'c': BY_SLUG[q['chapter']]['num'], 'x': plain(expand_inline(q['a']))})
    return idx


# ---------------------------------------------------------------- write
def write(rel, text):
    path = os.path.join(SITE, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(text)


def main():
    out_pages = []
    for p in PAGES:
        doc = render(p)
        if p['slug'] == 'home':
            write('index.html', doc)
        elif p['slug'] == '404':
            write('404.html', doc)
        else:
            write(f"{p['slug']}/index.html", doc)
        out_pages.append(p)
    write('search.json', json.dumps(search_index(), ensure_ascii=False, separators=(',', ':')))
    # sitemap
    urls = []
    for p in out_pages:
        if p['slug'] == '404':
            continue
        imgs = ''.join(f'<image:image><image:loc>{DOMAIN}/{i}</image:loc></image:image>' for i in p.get('images', []))
        urls.append(f'  <url><loc>{DOMAIN}{url_of(p)}</loc><lastmod>{CFG["updated"]}</lastmod>{imgs}</url>')
    write('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
          + '\n'.join(urls) + '\n</urlset>\n')
    write('robots.txt', f'User-agent: *\nAllow: /\n\nSitemap: {DOMAIN}/sitemap.xml\n')
    print('built', len(out_pages), 'pages')


if __name__ == '__main__':
    main()
