"""Charts for zabriskie.fyi, drawn at build time as inline SVG from src/charts.json.

    {{chart:road-tax}}    in a page: a figure with the chart, its caption and a table of its numbers

Each chart is drawn twice, for a wide and a narrow column (site.css shows one, by the width of the chart's box),
so that its text keeps a readable size. Colours come from site.css (.chart, light and dark), never from here.
Every value is in the table under the chart; site.js adds a readout for the pointer and the keyboard, from the
data-items of the drawing that is shown.
"""
import html
import json

esc = lambda s: html.escape(str(s), quote=True)


def euro(v):
    return f'€{v:,.0f}'


def num(v, digits=0):
    return f'{v:,.{digits}f}'


def text(x, y, s, cls='', anchor='start', weight=None):
    w = f' font-weight="{weight}"' if weight else ''
    c = f' class="{cls}"' if cls else ''
    return f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}"{c}{w}>{esc(s)}</text>'


def items_attr(items):
    # site.js reads this; single quotes around it, so no single quote inside
    return esc(json.dumps(items, ensure_ascii=False, separators=(',', ':')))


# ---------------------------------------------------------------- road tax against mass: two lines and three cars
def tax_svg(c, layout):
    rows = c['rows']
    wide = layout == 'wide'
    W, H = (760, 420) if wide else (360, 410)
    left, right, top, bottom = (62, 168, 20, 64) if wide else (46, 14, 64, 52)
    pw, ph = W - left - right, H - top - bottom
    x0, x1 = c['x']['min'], c['x']['max']
    y0, y1 = c['y']['min'], c['y']['max']
    X = lambda kg: left + (kg - x0) / (x1 - x0) * pw
    Y = lambda v: top + ph - (v - y0) / (y1 - y0) * ph
    fs = 13 if wide else 12
    out = [f'<svg class="chart-{layout}" viewBox="0 0 {W} {H}" role="img" aria-labelledby="{c["id"]}-{layout}-t {c["id"]}-{layout}-d"'
           f' style="font-size:{fs}px" data-axis="x" data-plot="{esc(json.dumps([left, top, left + pw, top + ph]))}"'
           f" data-items='{{items}}'>",
           f'<title id="{c["id"]}-{layout}-t">{esc(c["title"])}</title><desc id="{c["id"]}-{layout}-d">{esc(c["desc"])}</desc>']
    # grid and axes: hairlines, recessive
    for t in c['y']['ticks']:
        cls = 'axis' if t == y0 else 'grid'
        out.append(f'<line class="{cls}" x1="{left}" x2="{left + pw}" y1="{Y(t):.1f}" y2="{Y(t):.1f}"/>')
        out.append(text(left - 8, Y(t) + 4, euro(t), 'tick', 'end'))
    for t in c['x']['ticks']:
        out.append(f'<line class="axis" x1="{X(t):.1f}" x2="{X(t):.1f}" y1="{top + ph}" y2="{top + ph + 5}"/>')
        # in the narrow drawing the last label ends at the plot's edge instead of hanging over the box
        out.append(text(X(t), top + ph + 20, num(t), 'tick', 'end' if not wide and t == x1 else 'middle'))
    out.append(text(left + pw / 2, H - 12, c['x']['title'], 'axis-title', 'middle'))
    # the readout's hairline, moved by site.js
    out.append(f'<line class="xhair" x1="{left}" x2="{left}" y1="{top}" y2="{top + ph}"/>')
    # series
    for s in c['series']:
        pts = ' '.join(f'{X(r["kg"]):.1f},{Y(r[s["key"]]):.1f}' for r in rows)
        out.append(f'<polyline class="line {s["css"]}" points="{pts}"/>')
    # series names: at the line ends where there is room, else a legend of line keys above the plot
    if wide:
        last = rows[-1]
        for s in c['series']:
            y = Y(last[s['key']]) + 4
            for k, ln in enumerate(s['label']):
                out.append(text(left + pw + 10, y + k * 16, ln, 'lbl'))
    else:
        for k, s in enumerate(c['series']):
            y = 16 + k * 20
            out.append(f'<line class="line {s["css"]}" x1="0" x2="22" y1="{y - 4}" y2="{y - 4}"/>')
            out.append(text(30, y, ' '.join(s['label']), 'lbl'))
    # the readout dots, one per series and mass class, shown by site.js
    for i, r in enumerate(rows):
        for s in c['series']:
            out.append(f'<circle class="hdot {s["css"]}" data-i="{i}" cx="{X(r["kg"]):.1f}" cy="{Y(r[s["key"]]):.1f}" r="4"/>')
    # the cars: a dot on their line and a label beside it
    for p in c['points']:
        px, py = X(p['kg']), Y(p['value'])
        if p.get('from'):   # a step from another point (the Model Y's rate from 2030)
            fx, fy = X(p['from']['kg']), Y(p['from']['value'])
            out.append(f'<line class="connector" x1="{fx:.1f}" x2="{px:.1f}" y1="{fy - 6:.1f}" y2="{py + 6:.1f}"/>')
        out.append(f'<circle class="dot {p["series"]}{" hollow" if p.get("hollow") else ""}" cx="{px:.1f}" cy="{py:.1f}" r="5"/>')
        pl = p[layout]
        lines = pl['lines']
        for k, ln in enumerate(lines):
            out.append(text(px + pl['dx'], py + pl['dy'] + k * (fs + 3), ln, 'lbl halo' + (' strong' if k == 0 and pl.get('bold', True) else ''), pl['anchor']))
    # hit area for the pointer
    out.append(f'<rect class="hit" x="{left}" y="{top}" width="{pw}" height="{ph}"/>')
    out.append('</svg>')
    items = []
    for r in rows:
        lines = [[f'{num(r["kg"])} kg', 'ready to drive']]
        for s in c['series']:
            lines.append([euro(r[s['key']]), s['short']])
        items.append({'x': round(X(r['kg']), 1), 'y': round(min(Y(r[s['key']]) for s in c['series']), 1), 'lines': lines})
    return '\n'.join(out).replace('{items}', items_attr(items))


def tax_table(c):
    head = '<tr><th class="num">Mass ready to drive</th>' + ''.join(f'<th class="num">{esc(s["short"])}, a year</th>' for s in c['series']) + '</tr>'
    body = ''.join('<tr><td class="num">' + f'{num(r["kg"])} kg</td>' + ''.join(f'<td class="num">{euro(r[s["key"]])}</td>' for s in c['series']) + '</tr>' for r in c['rows'])
    return head, body


# ---------------------------------------------------------------- lifecycle greenhouse gases: stacked bars
def bar_path(x, y, w, h, r_left, r_right):
    """A bar from x to x+w, with rounded corners only where asked (the data end), square at the baseline."""
    rl, rr = min(r_left, w / 2, h / 2), min(r_right, w / 2, h / 2)
    return (f'M{x + rl:.1f},{y:.1f} H{x + w - rr:.1f} ' + (f'A{rr},{rr} 0 0 1 {x + w:.1f},{y + rr:.1f} ' if rr else '')
            + f'V{y + h - rr:.1f} ' + (f'A{rr},{rr} 0 0 1 {x + w - rr:.1f},{y + h:.1f} ' if rr else '')
            + f'H{x + rl:.1f} ' + (f'A{rl},{rl} 0 0 1 {x:.1f},{y + h - rl:.1f} ' if rl else '')
            + f'V{y + rl:.1f} ' + (f'A{rl},{rl} 0 0 1 {x + rl:.1f},{y:.1f} ' if rl else '') + 'Z')


def bars_svg(c, layout):
    bars, parts = c['bars'], c['parts']
    wide = layout == 'wide'
    fs = 13 if wide else 12
    n = len(bars)
    if wide:
        W, label_w, x0, top, row, bar_h = 760, 230, 238, 52, 44, 22
        pw = 470
        H = top + n * row + 52
    else:
        W, x0, top, row, bar_h = 360, 0, 70, 54, 20
        pw = 300
        H = top + n * row + 46
    xmax = c['x']['max']
    X = lambda v: x0 + v / xmax * pw
    out = [f'<svg class="chart-{layout}" viewBox="0 0 {W} {H}" role="img" aria-labelledby="{c["id"]}-{layout}-t {c["id"]}-{layout}-d"'
           f' style="font-size:{fs}px" data-axis="y" data-plot="{esc(json.dumps([0, top - 10, W, top + n * row]))}"'
           f" data-items='{{items}}'>",
           f'<title id="{c["id"]}-{layout}-t">{esc(c["title"])}</title><desc id="{c["id"]}-{layout}-d">{esc(c["desc"])}</desc>']
    # legend: a swatch per part, in the order of the stack
    lx, ly = (x0, 18) if wide else (0, 16)
    for k, p in enumerate(parts):
        if wide:
            out.append(f'<rect class="seg {p["css"]}" x="{lx:.1f}" y="{ly - 10}" width="12" height="12" rx="2"/>')
            out.append(text(lx + 18, ly, p['label'], 'lbl'))
            lx += 18 + len(p['label']) * 6.6 + 22
        else:
            out.append(f'<rect class="seg {p["css"]}" x="0" y="{ly - 10 + k * 20}" width="12" height="12" rx="2"/>')
            out.append(text(18, ly + k * 20, p['label'], 'lbl'))
    # gridlines and ticks
    base = top + n * row - (row - bar_h) / 2 + 4
    for t in c['x']['ticks'] if wide else c['x']['ticks_narrow']:
        out.append(f'<line class="{"axis" if t == 0 else "grid"}" x1="{X(t):.1f}" x2="{X(t):.1f}" y1="{top - 6}" y2="{base:.1f}"/>')
        out.append(text(X(t), base + 16, num(t), 'tick', 'middle' if t else 'start'))
    out.append(text(x0 + pw / 2 if wide else 0, H - 10, c['x']['title'], 'axis-title', 'middle' if wide else 'start'))
    items = []
    for i, b in enumerate(bars):
        y = top + i * row + (row - bar_h) / 2 if wide else top + i * row + 18
        g = [f'<g class="bar" data-i="{i}">']
        if wide:
            g.append(text(label_w, y + bar_h / 2 + 4, b['label'], 'lbl' + (' strong' if b.get('ours') else ''), 'end'))
        else:
            g.append(text(0, y - 6, b['label'], 'lbl halo' + (' strong' if b.get('ours') else '')))
        x = x0
        vals = [b[p['key']] for p in parts]
        for k, (p, v) in enumerate(zip(parts, vals)):
            w = X(v) - x0
            gap = 2 if k else 0   # a 2px gap of the surface between touching segments
            last = k == len(parts) - 1
            g.append(f'<path class="seg {p["css"]}" d="{bar_path(x + gap, y, w - gap, bar_h, 0, 4 if last else 0)}"/>')
            x += w
        g.append(text(x + 6, y + bar_h / 2 + 4, b['shown'], 'lbl value'))
        g.append('</g>')
        out += g
        lines = [[f'{b["shown"]} g/km', b['label']]] + [[num(b[p['key']], 1), p['short']] for p in parts] + [[f'{b["life_t"]:.0f} t CO₂e', 'over 240,000 km']]
        items.append({'x': round(x, 1), 'y': round(y + bar_h / 2, 1), 'lines': lines})
    out.append('</svg>')
    return '\n'.join(out).replace('{items}', items_attr(items))


def bars_table(c):
    parts = c['parts']
    head = '<tr><th>Car</th>' + ''.join(f'<th class="num">{esc(p["short"].capitalize())}</th>' for p in parts) + '<th class="num">Total, g/km</th><th class="num">Over 240,000 km</th><th>Source</th></tr>'
    body = ''.join(f'<tr><td>{esc(b["label"])}</td>' + ''.join(f'<td class="num">{num(b[p["key"]], 1)}</td>' for p in parts)
                   + f'<td class="num">{num(b["total"], 1)}</td><td class="num">{b["life_t"]:.1f} t</td><td>{esc(b["src"])}</td></tr>' for b in c['bars'])
    return head, body


KINDS = {'tax-by-mass': (tax_svg, tax_table), 'stacked-bars': (bars_svg, bars_table)}


def render(name, all_charts):
    c = dict(all_charts[name])
    c['id'] = 'chart-' + name
    draw, table = KINDS[c['kind']]
    head, body = table(c)
    # the box is focusable: arrow keys move the readout (site.js); the table under it holds every value
    return (f'<figure class="fig" data-chart="{name}">'
            f'<div class="chart" data-chart="{name}" tabindex="0" aria-describedby="{c["id"]}-how">'
            f'{draw(c, "wide")}{draw(c, "narrow")}'
            f'<p class="visually-hidden" id="{c["id"]}-how">Chart. With the keyboard, the arrow keys read the values one by one. They are also in the table under the chart.</p></div>'
            f'<figcaption>{c["caption"]}</figcaption></figure>'
            f'<details class="chart-data"><summary>{esc(c["table_summary"])}</summary>'
            f'<div class="tbl"><table aria-label="{esc(c["table_label"])}"><thead>{head}</thead><tbody>{body}</tbody></table></div></details>')
