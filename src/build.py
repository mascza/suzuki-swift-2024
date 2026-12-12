#!/usr/bin/env python3
"""Build zabriskie.fyi into ../site from the page sources in ./content and ./site.json.

    python3 src/build.py

Page sources are HTML fragments. Each starts with a comment holding its settings as JSON:

    <!--meta {"slug": "speakers", "kind": "chapter", "num": 1, ...} -->

Shorthands that the build expands inside a page:
    {{M}} {{R}} {{T}} {{U}} {{O}} {{I}}   source tags (O: measured on our own car)
    [[slug#id]] / [[slug#id|text]]      link to a section of another page ("section 3.2")
    [[#id]] / [[#id|text]]              link to a section of this page
    [[slug]] / [[slug|text]]            link to a chapter ("chapter 3, Spare-wheel well damping")
    {{dl:files/x.pdf|Label}}            download button with format and size
    {{model:assets/x.glb|Title|alt text|camera orbit}}   3D viewer, loaded on request
    {{youtube:ID|start seconds|title|note}}              video, loaded on request
    {{gallery:trip}}                    photo gallery from site.json
    {{chart:road-tax}}                  a chart from charts.json, drawn by charts.py, with its table of numbers
    {{legend}}                          the list of source tags
Only <h2 id="..."> headings are numbered and listed under "On this page".
A chapter's colour is its "stratum" (--s1 to --s9 in site.css), else its number: a chapter keeps its colour when a new one goes in front.
<figure class="fig"> captions get "Fig. N.k".
"""
import hashlib
import html
import json
import os
import re
import sys
from datetime import date

import charts

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(ROOT)
SITE = os.path.join(REPO, 'site')
CFG = json.load(open(os.path.join(ROOT, 'site.json'), encoding='utf-8'))
CHARTS = json.load(open(os.path.join(ROOT, 'charts.json'), encoding='utf-8'))
DOMAIN = CFG['domain'].rstrip('/')
TAGS = {
    'M': 'Manufacturer document', 'R': 'Retailer listing', 'T': 'Magazine or press test',
    'S': 'Study or official source', 'U': 'Report by another owner or a shop', 'O': 'Our own measurement or observation on this car',
    'I': 'Our calculation or inference',
}
# The letters as a character class for the patterns below: a tag added to TAGS is then expanded everywhere.
TAG_LETTERS = '[' + ''.join(TAGS) + ']'
# Words a visitor may type for a word the notes use: an entry that has the pattern on the left is also found by the words on the right.
SEARCH_SYNONYMS = [
    (r'\btyres?\b', 'tire tires'),
    (r'\blicen[cs]e', 'license licence'),
    (r'\bdamp(ing|ed|s)?\b|sound deadening', 'soundproofing deadening insulation デッドニング 制振'),
    (r'\bspeakers?\b', 'スピーカー'),
    (r'spare wheel|space saver', 'spare tyre spare tire スペアタイヤ テンパータイヤ'),
    (r'fuel consumption|L/100 km', 'mpg economy mileage 燃費'),
    (r'\btemplates?\b', 'stencil 型紙'),
    (r'\bboot\b', 'trunk'),
    (r'\bbonnet\b', 'hood'),
    (r'ground clearance', 'lift kit ride height'),
    (r'hole pattern|three holes|door holes', 'bolt pattern screw holes PCD'),
    (r'4 × 100', '4x100 PCD bolt pattern'),
    (r'165 mm', '6.5 inch 16.5 cm 17 cm'),
    (r'\bcolour', 'color'),
    (r'aluminium', 'aluminum'),
    (r'road tax', 'MRB motorrijtuigenbelasting wegenbelasting vehicle tax 自動車税'),
    (r'electric cars?|\bEVs?\b', 'electric vehicle BEV 電気自動車'),
    (r'all-season', 'all season all-weather allwetter ganzjahresreifen オールシーズンタイヤ'),
]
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


def stratum(page):
    """The colour of a chapter: its "stratum" if it has one, else its number."""
    return page.get('stratum') or page.get('num')


def color_vars(page):
    n = stratum(page)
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


# ---------------------------------------------------------------- accessibility of generated markup
# A space for assistive technology, copied text and the search index. It has no width (.sr-space in site.css):
# the eye already has the margin of .secno.
SR_SPACE = '<span class="sr-space"> </span>'


def linked_heading(level, sid, attrs, num, inner):
    """A heading with a "#" link to itself. The link stands beside the heading for assistive technology, not in it,
    so the name of the heading is its number and its text: the <hN> keeps its id and its styles but gives up its
    role, and the span inside it is the heading that screen readers list."""
    inner = inner.strip()
    # a decorative element in front (the colour swatch of a quick-answers group) stays a child of the <hN>, for its layout
    deco = re.match(r'(?:<span[^>]*aria-hidden="true"[^>]*></span>\s*)*', inner).group(0)
    inner = inner[len(deco):]
    title = esc(html.unescape(re.sub(r'<[^>]+>', '', inner)).strip())
    return (f'<h{level} id="{sid}"{attrs} role="presentation">{deco}<span role="heading" aria-level="{level}">{num}{inner}</span>'
            f'<a class="anchor" href="#{sid}" aria-label="Link to this section: {title}">#</a></h{level}>')


def name_tables(page, body):
    """Tables: a name (an aria-label in the source, else the one header cell that spans the table, else the heading
    above), a scope on every header cell, and a wrapper that the keyboard can reach, to scroll a wide table.
    site.js takes the wrapper out of the tab order again while the table fits."""
    def one(m):
        cls, attrs, inner = m.group(1), m.group(2), m.group(3)
        given = re.search(r'\baria-label="([^"]*)"', attrs)
        if given:
            name = given.group(1)
        else:
            span = re.search(r'<thead>\s*<tr>\s*<th colspan="\d+">(.*?)</th>\s*</tr>\s*</thead>', inner, re.S)
            above = re.findall(r'<h[23] id="[^"]+"[^>]*>(.*?)</h[23]>', body[:m.start()], re.S)
            text = span.group(1) if span else above[-1] if above else page.get('nav', '')
            name = esc(html.unescape(re.sub(r'<[^>]+>|\{\{' + TAG_LETTERS + r'\}\}', '', text)).strip())
            attrs += f' aria-label="{name}"'
        head, end, rows = inner.partition('</thead>')
        if not end:
            head, rows = '', inner
        scope = lambda part, value: re.sub(r'<th(?=[\s>])(?![^>]*\bscope=)', f'<th scope="{value}"', part)
        return (f'<div class="{cls}" role="region" aria-label="{name}" tabindex="0">'
                f'<table{attrs}>{scope(head, "col")}{end}{scope(rows, "row")}</table></div>')
    return re.sub(r'<div class="(tbl[^"]*)">\s*<table([^>]*)>(.*?)</table>\s*</div>', one, body, flags=re.S)


JA = '\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef'  # CJK punctuation, kana, ideographs, full-width forms
JA_RUN = re.compile(f'[0-9]*[{JA}](?:[{JA}0-9 \u2600-\u27bf]*[{JA}])?')  # a run may hold digits, spaces and signs such as U+266B
VOID = ('area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr')


def mark_japanese(markup):
    """Wrap Japanese text in <span lang="ja"> (WCAG 3.1.2), unless an element around it already says lang="ja"."""
    out, open_els = [], []  # open_els: (tag name, inside lang="ja") for every element still open
    for part in re.split(r'(<[^>]+>)', markup):
        tag = re.match(r'<(/?)([a-zA-Z][a-zA-Z0-9-]*)', part)
        if tag:
            name = tag.group(2).lower()
            if tag.group(1):
                while open_els and open_els.pop()[0] != name:
                    pass
            elif name not in VOID and not part.endswith('/>'):
                open_els.append((name, 'lang="ja' in part or bool(open_els and open_els[-1][1])))
        elif not part.startswith('<') and not (open_els and (open_els[-1][1] or open_els[-1][0] in ('script', 'style'))):
            part = JA_RUN.sub(lambda m: f'<span lang="ja">{m.group(0)}</span>', part)
        out.append(part)
    return ''.join(out)


# A number stays on one line with its unit, a tyre width with its rim, "section" with its number, a part number
# or a model code with its hyphens (UD-K536, 89913-53RV2-000, 5AA-ZCEDS), and a span of years (2017–2023).
UNITS = r'mm|cm|km/h|km/L|kWh/100 km|kWh|kg/kWh|km|m²|m|kg|g/km|g|t|Ω|dB|kHz|Hz|L/100 km|L|%|°C|V|W|Ah|Nm|bar|px|kB|MB|mpg'
TOGETHER = re.compile(
    r'(?<![\w.,/-])(?:'
    r'Ø?\d[\d.,]*(?:[–/]\d[\d.,]*)? (?:' + UNITS + r')(?![\w/²])'
    r'|\d{3}/\d{2} R\d{2}\b'
    r'|(?:[Ss]ection|[Cc]hapter|Fig\.|[Pp]ages?) \d+(?:\.\d+)?(?![\w])'
    r'|(?=[A-Z0-9-]*\d)[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,8})+(?![\w-])'
    r'|\d{4}–\d{4}(?![\w–])'
    r')')


def keep_together(markup):
    """Wrap such pairs in <span class="nowrap">. Only in running text: not where a span cannot stand, and not in
    buttons and navigation, where the text is laid out as flex or grid items and a span would be set apart by the gap."""
    out, open_els = [], []  # open_els: (tag name, no spans in here) for every element still open
    for part in re.split(r'(<[^>]+>)', markup):
        tag = re.match(r'<(/?)([a-zA-Z][a-zA-Z0-9-]*)', part)
        if tag:
            name = tag.group(2).lower()
            if tag.group(1):
                while open_els and open_els.pop()[0] != name:
                    pass
            elif name not in VOID and not part.endswith('/>'):
                skip = (name in ('script', 'style', 'svg', 'select', 'textarea', 'code', 'pre', 'title', 'button', 'nav')
                        or bool(re.search(r'class="[^"]*\bbtn\b', part)) or bool(open_els and open_els[-1][1]))
                open_els.append((name, skip))
        elif not part.startswith('<') and not (open_els and open_els[-1][1]):
            part = TOGETHER.sub(lambda m: f'<span class="nowrap">{m.group(0)}</span>', part)
        out.append(part)
    return ''.join(out)


# ---------------------------------------------------------------- shorthands
def expand(page, body):
    body = re.sub(r'\{\{chart:([a-z0-9-]+)\}\}', lambda m: charts.render(m.group(1), CHARTS), body)
    body = body.replace('{{turnstile}}', CFG['turnstileSiteKey'])
    body = re.sub(r'\{\{v:([^}]+)\}\}', lambda m: f'{m.group(1)}?v={file_hash(m.group(1))}', body)

    body = name_tables(page, body)

    def tag(m):
        # the letter is for the eye; a screen reader does not read a title, so it gets the meaning as the tag's name
        k = m.group(1)
        return f'<span class="tag" title="{TAGS[k]}" role="img" aria-label="Source: {TAGS[k].lower()}">{k}</span>'
    # A tag stays on the line of the last word of its claim: a no-break space before it. That holds only because
    # .tag is a plain inline box in site.css: a browser may always break beside an inline-block or inline-grid.
    body = re.sub(r'(?<=\S)[ \t\n]+\{\{(' + TAG_LETTERS + r')\}\}', lambda m: '&nbsp;' + tag(m), body)
    body = re.sub(r'\{\{(' + TAG_LETTERS + r')\}\}', tag, body)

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
            if not sec and (not text or f'id="{sid}"' not in dest['body']):
                sys.exit(f"{page['src']}: unknown section {target}")
            # A link into another page says which chapter it leads to: "section 4.1, Spare wheel".
            label = text or (f"section {sec['num']}" + (f", {dest['nav']}" if dest is not page and dest.get('nav') else '') if sec and sec['num'] else (sec['title'] if sec else sid))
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
        # the button is named after the model, the note beside it is its description, and the last line says when it loads
        note = 'viewer-' + re.sub(r'[^a-z0-9]+', '-', os.path.basename(path).rsplit('.', 1)[0].lower())
        return (f'<div class="viewer"><div class="viewer-head"><b>{title}</b>'
                f'<span class="muted small" id="{note}">{fmt_of(path)}, {human_size(size_of(path))}. Loads when you press the button. Then drag to turn, scroll or pinch to zoom, or use the buttons under the model.</span></div>'
                f'<div class="viewer-stage">{pimg}<button class="btn" type="button" data-model="/{path}" data-alt="{esc(alt)}"{orbit_attr} aria-describedby="{note}">'
                f'{ICON_CUBE}<span data-label>Turn it in 3D</span><span class="visually-hidden">({title})</span></button></div>'
                f'<span class="visually-hidden" role="status"></span></div>')
    body = re.sub(r'\{\{model:([^}]+)\}\}', model, body)

    def youtube(m):
        vid, start, title, note = m.group(1).split('|')
        return (f'<div class="video-wrap"><div class="video" id="video-{vid}">'
                f'<button class="video-start" type="button" data-youtube="{vid}" data-start="{start}" data-title="{esc(title)}">'
                f'<span class="play">{ICON_PLAY}</span><span class="visually-hidden">Play video: </span><span class="v-title">{title}</span>'
                f'<span class="v-note">{note}</span></button></div></div>')
    body = re.sub(r'\{\{youtube:([^}]+)\}\}', youtube, body)
    # {{legend}}: the list of source tags, written once in TAGS above
    body = body.replace('{{legend}}', legend_html())

    def thumb_srcset(thumb):
        # Narrower copies beside a 640 px thumbnail (x-thumb-400.jpg, x-thumb-540.jpg) let a phone or a
        # 1x screen fetch fewer bytes. A tile is at most 299 px wide: 2 across up to 640 px, then 3 across.
        stem, ext = thumb.rsplit('.', 1)
        small = [f'/{stem}-{w}.{ext} {w}w' for w in (400, 540) if os.path.isfile(os.path.join(SITE, f'{stem}-{w}.{ext}'))]
        if not small:
            return ''
        return (f' srcset="{", ".join(small)}, /{thumb} 640w"'
                ' sizes="auto, (max-width: 640px) calc(50vw - 21px), (max-width: 900px) calc(33.4vw - 20px), 287px"')

    def gallery(m):
        items = CFG['galleries'][m.group(1)]
        out = ['<div class="gallery" data-gallery>']
        for it in items:
            out.append(
                f'<figure><a href="/{it["full"]}" data-caption="{esc(it["caption"])}">'
                f'<img src="/{it["thumb"]}"{thumb_srcset(it["thumb"])} width="640" height="480" loading="lazy" decoding="async" alt="{esc(it["alt"])}"></a>'
                f'<figcaption>{it["caption"]}</figcaption></figure>')
        out.append('</div>')
        return ''.join(out)
    body = re.sub(r'\{\{gallery:([^}]+)\}\}', gallery, body)

    # a picture that links to a file says so in the link's name, with format and size
    def file_link(m):
        path = m.group(1)
        return (f'<a href="/{path}">{m.group(2)}<span class="visually-hidden"> ({fmt_of(path)}, '
                f'{human_size(size_of(path))})</span></a>')
    body = re.sub(r'<a href="/(files/[^"]+)">(<img[^>]*>)</a>', file_link, body)

    # number the h2s and give every heading with an id a link to itself
    counter = {'i': 0}

    def h2(m):
        sid, attrs, inner = m.group(1), m.group(2), m.group(3)
        sec = page['section_by_id'].get(sid)
        num = f'<span class="secno">{sec["num"]}</span>{SR_SPACE}' if sec and sec['num'] else ''
        return linked_heading(2, sid, attrs, num, inner)
    body = H2_RE.sub(h2, body)
    body = re.sub(r'<h3 id="([^"]+)"([^>]*)>(.*?)</h3>',
                  lambda m: linked_heading(3, m.group(1), m.group(2), '', m.group(3)),
                  body, flags=re.S)

    # figure numbers
    fig = {'i': 0}

    def figcap(m):
        fig['i'] += 1
        n = f"{page['num']}.{fig['i']}" if page.get('num') else str(fig['i'])
        return f'{m.group(1)}<figcaption><span class="fig-no">Fig. {n}</span>{SR_SPACE}'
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
    og_type = 'article' if page['kind'] == 'chapter' else 'website'
    image = DOMAIN + '/assets/img/og-card.jpg'
    image_alt = 'Card reading "Suzuki Swift 2024+ workshop notes" beside a photo of the Swift from behind on a gravel track'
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
        lines.append('<meta name="robots" content="max-image-preview:large">')
    else:
        lines.append('<meta name="robots" content="noindex">')
    lines += [
        '<meta name="theme-color" content="#fcfbf9" media="(prefers-color-scheme: light)">',
        '<meta name="theme-color" content="#1b1917" media="(prefers-color-scheme: dark)">',
        f'<meta property="og:type" content="{og_type}">',
        '<meta property="og:site_name" content="zabriskie.fyi">',
        f'<meta property="og:title" content="{esc(page.get("og_title") or page.get("title") or page["h1"])}">',
        f'<meta property="og:description" content="{esc(desc)}">',
    ]
    if canonical:
        lines.append(f'<meta property="og:url" content="{canonical}">')
    lines += [
        f'<meta property="og:image" content="{image}">',
        '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
        f'<meta property="og:image:alt" content="{esc(image_alt)}">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:image:alt" content="{esc(image_alt)}">',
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
        # "<" goes out as its JSON escape so that no text in the data (a link in a quick answer) can end the script element
        lines.append('<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') + '</script>')
    lines.append('</head>')
    return '\n'.join(lines)


CAR = {
    '@type': 'Car', 'name': 'Suzuki Swift (2024 onwards)', 'brand': {'@type': 'Brand', 'name': 'Suzuki'}, 'model': 'Swift',
    'vehicleModelDate': '2024',
    'alternateName': ['Suzuki Swift UZ', 'SWIFT VI (ZC, ZD)', 'ZCEDS', 'ZDEDS', 'ZCDDS', 'ZDDDS', 'Swift Hybrid',
                      'Suzuki Swift 1.2 Dualjet Hybrid', 'スイフト 4代目', 'スイフト 5代目'],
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
        {'@type': 'ListItem', 'position': 1, 'name': BY_SLUG['home']['h1'], 'item': DOMAIN + '/'},
        {'@type': 'ListItem', 'position': 2, 'name': page['nav'], 'item': url}]}
    graph = [crumbs]
    if page['kind'] == 'chapter':
        # The headline names the car (the page title does, the h1 does not). An image is listed only if the page shows it.
        shown = expand(page, page['body'])
        published = page.get('published') or CFG.get('published') or min(u['date'] for u in CFG['updates'])
        graph.append({
            '@type': 'TechArticle', 'headline': page.get('title') or page['h1'], 'description': page['description'], 'url': url,
            'mainEntityOfPage': {'@type': 'WebPage', '@id': url},
            'inLanguage': 'en', 'datePublished': published, 'dateModified': CFG['updated'], 'author': AUTHOR, 'about': CAR,
            'image': [DOMAIN + '/' + i for i in page.get('images', []) if f'/{i}"' in shown] or [DOMAIN + '/assets/img/og-card.jpg'],
        })
    if page['slug'] == 'faq':
        def answer(a):
            # An answer is read away from this page, so its links stay, with full addresses. Source tags and other markup go.
            a = re.sub(r'\s*<(\w+) class="tag"[^>]*>.*?</\1>', '', expand_inline(a))
            a = a.replace('href="/', f'href="{DOMAIN}/').replace('href="#', f'href="{url}#')
            return re.sub(r'<(?!a |/a>)[^>]+>', '', a)
        graph.append({'@type': 'FAQPage', 'url': url, 'inLanguage': 'en', 'about': CAR, 'mainEntity': [
            {'@type': 'Question', 'name': q['q'], 'acceptedAnswer': {'@type': 'Answer', 'text': answer(q['a'])}}
            for q in CFG['faq']]})
    return {'@context': 'https://schema.org', '@graph': graph}


def expand_inline(s):
    """Shorthands in site.json text (faq answers, update notes), outside of any page."""
    return expand({'num': None, 'section_by_id': {}, 'src': 'site.json'}, s)


def topbar(page):
    links = []
    for slug, label in (('downloads', 'Downloads'), ('faq', 'Quick answers'), ('contact', 'Contact')):
        cur = ' aria-current="page"' if page['slug'] == slug else ''
        links.append(f'<a href="/{slug}/"{cur}>{label}</a>')
    # the home page has no chapter drawer: there the button jumps to the chapter list
    drawer = '' if page['slug'] == 'home' else ' aria-controls="chapters" aria-expanded="false"'
    return f'''<a class="skip" href="#main">Skip to content</a>
<aside class="ukraine" aria-label="Support Ukraine"><p><span class="flag" aria-hidden="true"></span><span class="long">{CFG["donate_short"]}</span><span class="short">{CFG["donate_mobile"]}</span></p></aside>
<header class="topbar">
  <div class="topbar-in">
    <button class="menu-btn" type="button"{drawer}><span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>Chapters</button>
    <a class="brand" href="/"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="brand-text"><span class="brand-name">zabriskie.fyi</span><span class="brand-sub">Suzuki Swift 2024+ workshop notes</span></span><span class="visually-hidden">home</span></a>
    <button class="search-toggle" type="button" aria-label="Search the notes" aria-controls="q" aria-expanded="false">{ICON_SEARCH}</button>
    <div class="search" role="search">
      {ICON_SEARCH}
      <label class="visually-hidden" for="q">Search the notes</label>
      <input id="q" type="text" inputmode="search" role="combobox" placeholder="Search the notes" autocomplete="off" spellcheck="false" aria-autocomplete="list" aria-controls="search-list" aria-expanded="false" aria-keyshortcuts="Control+K">
      <kbd aria-hidden="true">Ctrl K</kbd>
      <div class="search-results" id="search-results" hidden><div id="search-list" role="listbox" aria-label="Search results"></div></div>
      <div class="visually-hidden" id="search-status" role="status"></div>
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
    return (f'<nav class="onpage" aria-label="On this page" style="{color_vars(page)}"><h2>On this page</h2><ol>{lis}</ol>'
            f'<a class="back-top" href="#main">Back to top</a></nav>')


def pager(page):
    i = CHAPTERS.index(page)
    out = ['<nav class="pager" aria-label="Previous and next chapter">']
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
    strata = ''.join(f'<i style="background:var(--s{stratum(c)})"></i>' for c in CHAPTERS)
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
      <li><a href="/contact/">Contact</a></li><li><a href="/#ja" lang="ja" hreflang="ja">日本語の概要</a></li><li><a href="{CFG["repo"]}">Site source on GitHub</a></li>
      <li><a href="https://savelife.in.ua/">Donate: Come Back Alive</a></li></ul></div>
  </div>
</footer>'''


def human_date(iso):
    d = date.fromisoformat(iso)
    return f'{d.day} {d.strftime("%B")} {d.year}'


# ---------------------------------------------------------------- page bodies
def legend_html():
    return ('<p class="legend" id="tags">Source tags: ' + ', '.join(
        f'<span class="tag">{k}</span> {v[0].lower() + v[1:]}' for k, v in TAGS.items()) + '.</p>')


def render_chapter(page):
    body = expand(page, page['body'])
    total = len(CHAPTERS)
    lede = f'<p class="lede">{page["lede"]}</p>' if page.get('lede') else ''
    # The legend, and a pointer to it near the top, only on a page that uses the tags.
    legend = ''
    if re.search(r'\{\{[' + ''.join(TAGS) + r']\}\}', page['body']):
        legend = legend_html()
        note = '<p class="tagnote small muted">A boxed letter after a claim says where it comes from: <a href="#tags">source tags</a>.</p>'
        body, n = re.subn(r'(<div class="inshort">.*?</div>)', lambda m: m.group(1) + '\n' + note, body, count=1, flags=re.S)
        if not n:
            body = note + body
    main = f'''<main id="main" class="content" style="{color_vars(page)}">
<header class="chapter-head"><div class="chapter-no" aria-hidden="true">{page["num"]}</div><h1>{page["h1"]}</h1><p class="of">Suzuki Swift 2024+, chapter {page["num"]} of {total}</p></header>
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
    shell = keep_together(mark_japanese(shell))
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
    # the chips are labels, not links: the row ends with the one link, to the chapter that tells the codes apart
    codes = ''.join(f'<li>{c}</li>' for c in CFG['codes']) + f'<li><a href="{url_of(BY_SLUG["model-codes"])}">Which one is mine?</a></li>'
    first = CHAPTERS[0]
    column = []
    for ch in CHAPTERS:
        column.append(
            f'<li style="{color_vars(ch)}"><a href="{url_of(ch)}"><span class="bed"><span class="visually-hidden">Chapter </span><span class="n">{ch["num"]}</span></span>'
            f'<div class="txt"><h3>{esc(ch["nav"])}</h3><p>{ch["card"]}</p>'
            f'<span class="inside">{" / ".join(esc(s["title"]) for s in ch["sections"][:5])}</span></div></a></li>')
    dls = ''.join(dl_card(d) for d in CFG['downloads'] if d.get('home'))
    qas = ''.join(f'<h3>{esc(q["q"])}</h3><p>{expand_inline(q["a"])}</p>' for q in CFG['faq'] if q.get('home'))
    updates = ''.join(f'<li><time datetime="{u["date"]}">{human_date(u["date"])}</time><span>{expand_inline(u["text"])}</span></li>' for u in CFG['updates'])
    # In the page source, what follows <!--below--> is set under the two-column part, across the page: the Japanese summary.
    about, _, below = expand(page, page['body']).partition('<!--below-->')
    return f'''<main id="main">
<section class="hero">
  <div>
    <h1>{page["h1"]}</h1>
    <p class="lede">{page["lede"]}</p>
    <ul class="codes" aria-label="Names and codes these notes apply to">{codes}</ul>
    <div class="actions"><a class="btn" href="{url_of(first)}">Start with chapter {first["num"]}: {esc(first["nav"])}</a><a class="btn ghost" href="/downloads/">{ICON_DL}Templates and 3D files</a></div>
    <p>Also: <a href="/faq/">Quick answers</a>, <a href="/contact/">Contact</a>, <a href="#ja" lang="ja">日本語の概要</a>.</p>
  </div>
  <figure class="hero-photo">
    <picture>
      <!-- A phone shows the photograph 16:10: it gets that cut, at under half the weight of the tall one. -->
      <source media="(max-width: 960px)" srcset="/assets/img/hero-wide-800.jpg 800w, /assets/img/hero-wide-1200.jpg 1200w" sizes="(max-width: 640px) calc(100vw - 32px), calc(100vw - 40px)" width="1200" height="750">
      <img src="/assets/img/hero-1200.jpg" srcset="/assets/img/hero-700.jpg 700w, /assets/img/hero-800.jpg 800w, /assets/img/hero-1200.jpg 1200w" sizes="(max-width: 640px) calc(100vw - 32px), (max-width: 960px) calc(100vw - 40px), (max-width: 1440px) calc(42.5vw - 41px), 572px" width="1200" height="1380" alt="The author's 2025 Suzuki Swift 1.2 Dualjet Hybrid from behind, parked on a gravel track under trees at golden hour" fetchpriority="high">
    </picture>
    <figcaption>The car these notes come from: a 2025 Swift 1.2 Dualjet Hybrid, EU spec, on the road trip of chapter {BY_SLUG["road-trip"]["num"]}.</figcaption>
  </figure>
</section>
<section aria-labelledby="col-h">
  <div class="column-head"><h2 id="col-h">The chapters</h2><p>Each layer is one chapter, from the doors down to the codes on the paperwork.</p></div>
  <ol class="column">{"".join(column)}</ol>
</section>
<section class="home-grid">
  <div style="grid-column:1/-1">
    <h2>Downloads</h2>
    <div class="dl-list">{dls}</div>
    <p><a href="/downloads/">All downloads, with their licences</a></p>
  </div>
</section>
<section class="home-grid">
  <div class="qa">
    <h2>Quick answers</h2>
    {qas}
    <p style="margin-top:1rem"><a href="/faq/">All {len(CFG["faq"])} quick answers</a></p>
  </div>
  <div>
    {about}
    <h2 style="margin-top:2.4rem">Updates</h2>
    <ul class="updates">{updates}</ul>
  </div>
</section>
{below}
<section class="donate" aria-labelledby="don-h"><span class="flag" aria-hidden="true"></span><div><h2 id="don-h">If this helped</h2><p>{CFG["donate_long"]}</p></div></section>
</main>'''


def dl_card(d):
    """One download: what it is, the caution its chapter gives, what you need to use it, the section that explains it
    and its licence. site.json: "section" is the id of that section in the download's chapter ("our-ring"; "speakers#our-ring"
    works too); "caution", "needs" and "licence" are optional. Links in a card do not wrap (.dl p a), so they are kept short."""
    ch = BY_SLUG.get(d.get('chapter'))
    style = color_vars(ch) if ch else ''
    sec = ch['section_by_id'].get((d.get('section') or '').split('#')[-1]) if ch else None
    if d.get('section') and not sec:
        sys.exit(f"site.json: download {d['file']}: unknown section {d.get('chapter')}#{d['section']}")
    if sec:
        where = f'Explained in <a href="{url_of(ch)}#{sec["id"]}">section {sec["num"]}</a>, {esc(sec["title"])}.'
    else:
        where = f'From <a href="{url_of(ch)}">chapter {ch["num"]}</a>.' if ch else ''
    if d.get('licence'):
        where += f' <a href="/downloads/#licence">Licence</a>: {d["licence"]}.'
    text = f'<p>{d["desc"]}</p>'
    if d.get('caution'):
        text += f'<div class="caution">{d["caution"]}</div>'
    if d.get('needs'):
        text += f'<p><b>You need:</b> {d["needs"]}</p>'
    if where:
        text += f'<p>{where.strip()}</p>'
    return (f'<div class="dl" style="{style}"><span class="fmt" aria-hidden="true">{fmt_of(d["file"])}</span>'
            f'<div><h3>{d["title"]}</h3>{text}</div>'
            f'<a class="btn" href="/{d["file"]}" download>{ICON_DL}Download <span class="visually-hidden">{d["title"]}</span> <span class="meta">({fmt_of(d["file"])}, {human_size(size_of(d["file"]))})</span></a></div>')


# ---------------------------------------------------------------- generated page parts
def downloads_body():
    groups, jump = [], []
    for ch in CHAPTERS:
        items = [d for d in CFG['downloads'] if d.get('chapter') == ch['slug']]
        if not items:
            continue
        groups.append(f'<h2 id="{ch["slug"]}" class="group" style="{color_vars(ch)}"><span class="sw" aria-hidden="true"></span>{esc(ch["nav"])}</h2><div class="dl-list">' + ''.join(dl_card(d) for d in items) + '</div>')
        jump.append(f'<span class="nowrap"><a href="#{ch["slug"]}">{esc(ch["nav"])}</a> ({len(items)})</span>')
    total = sum(1 for d in CFG['downloads'] if d.get('chapter') in BY_SLUG)
    return f'<p>{total} files, by chapter: {", ".join(jump)}. <a href="#licence">Licences and credit lines</a> are at the end.</p>' + ''.join(groups)


def sources_body():
    # the key to the source tags comes first, made from TAGS so that it cannot fall behind the chapters
    out = ['<h2 id="tags">Source tags</h2><p>In the chapters, a letter in a small box right after a claim says where that claim comes from:</p><ul>'
           + ''.join(f'<li><span class="tag">{k}</span> {v}</li>' for k, v in TAGS.items()) + '</ul>']
    for ch in CHAPTERS:
        m = re.search(r'<section class="sources">\s*<h2[^>]*>.*?</h2>(.*?)</section>', ch['body'], re.S)
        if m:
            out.append(f'<h2 id="{ch["slug"]}" class="group" style="{color_vars(ch)}"><span class="sw" aria-hidden="true"></span>{esc(ch["nav"])}</h2>{m.group(1)}')
        else:
            out.append(f'<h2 id="{ch["slug"]}" class="group" style="{color_vars(ch)}"><span class="sw" aria-hidden="true"></span>{esc(ch["nav"])}</h2><p>This chapter cites no outside sources.</p>')
    return ''.join(out)


def faq_body():
    out, jump = [], []
    for ch in CHAPTERS:
        qs = [q for q in CFG['faq'] if q['chapter'] == ch['slug']]
        if not qs:
            continue
        # Every answer is shown: a question is a heading, its answer the paragraph under it.
        # A group heading is "about-<chapter>", so that no id is used twice (there is a question "speakers" too).
        items = ''.join(f'<h3 id="{q["id"]}">{esc(q["q"])}</h3><p>{q["a"]}</p>' for q in qs)
        # The group itself answers to the chapter's slug, the address these groups had before (/faq/#door-damping).
        old_id = '' if any(q['id'] == ch['slug'] for q in CFG['faq']) else f' id="{ch["slug"]}"'
        out.append(f'<section class="faq-group"{old_id} style="{color_vars(ch)}"><h2 id="about-{ch["slug"]}"><span class="sw" aria-hidden="true"></span>{esc(ch["nav"])}</h2><div class="qa">{items}</div></section>')
        jump.append(f'<span class="nowrap"><a href="#about-{ch["slug"]}">{esc(ch["nav"])}</a> ({len(qs)})</span>')
    return f'<p>{len(CFG["faq"])} questions, by chapter: {", ".join(jump)}.</p>' + ''.join(out)


for p in PAGES:
    if p['slug'] == 'downloads':
        p['body'] = p['body'].replace('{{downloads}}', downloads_body())
    if p['slug'] == 'sources':
        p['body'] = p['body'].replace('{{sources}}', sources_body())
    if p['slug'] == 'faq':
        p['body'] = p['body'].replace('{{faq}}', faq_body())
# ---------------------------------------------------------------- search index
def plain(s):
    s = re.sub(r'<(script|style|noscript|svg)[^>]*>.*?</\1>', ' ', s, flags=re.S)
    s = re.sub(r'<details class="chart-data">.*?</details>', ' ', s, flags=re.S)
    s = re.sub(r'<(p|div|span)\b[^>]*\shidden\b[^>]*>.*?</\1>', ' ', s, flags=re.S)
    s = re.sub(r'<section class="sources">.*?</section>', ' ', s, flags=re.S)
    s = re.sub(r'<p class="legend">.*?</p>', ' ', s, flags=re.S)
    s = re.sub(r'(?:\s|&nbsp;)*<span class="tag"[^>]*>[A-Z]</span>', '', s)
    s = re.sub(r'<a class="anchor"[^>]*>#</a>', '', s)
    s = re.sub(r'<span class="visually-hidden"[^>]*>[^<]*</span>', ' ', s)
    s = re.sub(r'</?(p|li|ul|ol|tr|td|th|h[1-6]|div|section|figure|figcaption|table|thead|tbody|br|details|summary)\b[^>]*>', ' ', s)
    s = re.sub(r'</?(span|b|a|i|em|strong|code|sub|sup)\b[^>]*>', lambda m: ' ' if m.group(0).startswith('<span class="sub"') else '', s)
    s = re.sub(r'<[^>]+>', '', s)
    s = html.unescape(s)
    return re.sub(r'\s+', ' ', s).strip()


def search_keywords(url, title, text):
    """Extra words an entry is found by. Strong ones: the words site.json lists for its address, and synonyms of words
    in its title. Weak ones: synonyms of words in its text."""
    strong = [CFG.get('search_keywords', {}).get(url, '')]
    weak = []
    for pattern, extra in SEARCH_SYNONYMS:
        if re.search(pattern, title, re.I):
            strong.append(extra)
        elif re.search(pattern, text, re.I):
            weak.append(extra)
    return ' '.join(w for w in strong if w), ' '.join(weak)


def search_index():
    """One entry per page, per numbered section, per linkable sub-section and per quick answer.
    t title, p where it is, c chapter number, x the whole text, kk and k extra words to be found by (strong and weak)."""
    idx = []

    def add(url, title, where, c, text):
        entry = {'u': url, 't': title, 'p': where, 'c': c, 'x': text}
        kk, k = search_keywords(url, title, text)
        if kk:
            entry['kk'] = kk
        if k:
            entry['k'] = k
        idx.append(entry)

    for p in PAGES:
        if p['slug'] in ('404',):
            continue
        base = url_of(p)
        c = stratum(p) or 0
        label = p['nav'] if p['slug'] != 'home' else 'Overview'
        body = expand(p, p['body'])
        if p['slug'] == 'home':
            # The home page is one entry, with its Japanese summary, so a Japanese query finds it.
            add(base, 'Overview', label, c, plain((p.get('lede') or '') + ' ' + body))
            ja = re.search(r'<section[^>]*id="ja"[^>]*>(.*?)</section>', body, re.S)
            if ja:
                add(base + '#ja', '日本語の概要', label, c, plain(ja.group(1)))
            continue
        lead = re.split(r'<h2 id=', body)[0]
        add(base, p['h1'], label, c, plain((p.get('lede') or '') + ' ' + lead))
        if p['slug'] in ('sources', 'faq'):
            continue  # the sources lists repeat every chapter; each quick answer gets its own entry below
        for part in re.split(r'(?=<h2 id=")', body)[1:]:
            m = re.match(r'<h2 id="([^"]+)"[^>]*>(.*?)</h2>', part, re.S)
            if not m:
                continue
            h2_title = plain(m.group(2)).rstrip('#').strip()
            subs = re.split(r'(?=<h3 id=")', part[m.end():])
            sub_titles = []
            for sub in subs[1:]:
                m3 = re.match(r'<h3 id="([^"]+)"[^>]*>(.*?)</h3>', sub, re.S)
                if not m3:
                    subs[0] += sub
                    continue
                t3 = plain(m3.group(2)).rstrip('#').strip()
                sub_titles.append(t3)
                add(f'{base}#{m3.group(1)}', t3, f'{label}, {h2_title}', c, plain(sub[m3.end():]))
            add(f'{base}#{m.group(1)}', h2_title, label, c, plain(subs[0] + ' ' + '. '.join(sub_titles)))
    for q in CFG['faq']:
        add(f'/faq/#{q["id"]}', q['q'], 'Quick answers', stratum(BY_SLUG[q['chapter']]), plain(expand_inline(q['a'])))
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
        # A shorthand that no rule expanded would be printed as it stands: stop, and say where.
        left = re.findall(r'\{\{[^{}<>]{0,60}\}\}|\[\[[^\[\]<>]{0,60}\]\]', re.sub(r'<script\b.*?</script>', '', doc, flags=re.S))
        if left:
            sys.exit(f'{p["slug"]}: shorthand left unexpanded: {sorted(set(left))}')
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
        # Images: the listed ones that the page really shows and every full-size photo of its gallery, in page order.
        doc = render(p).split('<body', 1)[1]
        shown = [i for i in p.get('images', []) if f'/{i}"' in doc]
        shown += [it['full'] for g in re.findall(r'\{\{gallery:([^}]+)\}\}', p['body']) for it in CFG['galleries'][g] if it['full'] not in shown]
        shown.sort(key=lambda i: doc.find(f'/{i}"'))
        imgs = ''.join(f'<image:image><image:loc>{DOMAIN}/{i}</image:loc></image:image>' for i in shown)
        urls.append(f'  <url><loc>{DOMAIN}{url_of(p)}</loc><lastmod>{CFG["updated"]}</lastmod>{imgs}</url>')
    write('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
          + '\n'.join(urls) + '\n</urlset>\n')
    write('robots.txt', f'User-agent: *\nAllow: /\n\nSitemap: {DOMAIN}/sitemap.xml\n')
    print('built', len(out_pages), 'pages')


if __name__ == '__main__':
    main()
