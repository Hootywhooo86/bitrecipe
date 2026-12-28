"""Generates app/js/food-art.js: the 24x24 category icons, drawn in the same
128-bit style as the logo. Each icon is a few lit shapes; this script turns
them into pixel maps with hue-shifted ramps, selective outlines, inner contact
shading and soft corner pixels. Run: python3 scripts/food-art.py
(Pure standard library, so anyone can re-run it after tweaking a shape.)"""
import json
import math
import os

S = 24
SS = 4
LIGHT = (-0.55, -0.7, 0.5)
_l = math.sqrt(sum(c * c for c in LIGHT))
LIGHT = tuple(c / _l for c in LIGHT)

# Material ramps: light, base, shade, deep, outline. Shadows lean purple/blue,
# highlights warm, like the logo. Food keeps food colours (an egg is yellow
# whatever theme you pick); outlines and UI around the icons follow the theme.
MATS = {
    'cream':   ['#ffffff', '#f6eedd', '#dcc6a4', '#a98c78', '#4b3346'],
    'yolk':    ['#fff4a3', '#ffc62a', '#f08a00', '#b4471a', '#5a1f1f'],
    'bread':   ['#ffe6a8', '#eab162', '#c27935', '#87462a', '#45202a'],
    'lettuce': ['#d4f78f', '#72d13c', '#2f9a48', '#1f6350', '#0f3338'],
    'tomato':  ['#ffb8a3', '#ff5a4a', '#d42a46', '#8c1a4c', '#45102e'],
    'meat':    ['#ffd29b', '#de8b46', '#a95730', '#6e3430', '#3a1724'],
    'bone':    ['#ffffff', '#efe8dc', '#c9bdb0', '#8c7f86', '#3f3346'],
    'bowl':    ['#d9eeff', '#7fb2ff', '#4a6ad6', '#33409a', '#171a52'],
    'pink':    ['#ffe3f2', '#ff9cc9', '#e05f9f', '#a3367f', '#4e1442'],
    'teal':    ['#bdfff0', '#43d6bf', '#1f9a9e', '#1d5f7a', '#0b2c45'],
    'glass':   ['#f4fcff', '#c4ecff', '#8ac6ec', '#5a8cc4', '#1f3466'],
    'juice':   ['#ffe4a0', '#ffb02e', '#f2761a', '#b9452a', '#5a1d24'],
    'silver':  ['#ffffff', '#dfe4ee', '#a9b2c8', '#6e7596', '#2c2d4a'],
}
CH = {}  # (material, index) -> letter
LETTERS = iter('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#$%&*+=?!~^')
for m, ramp in MATS.items():
    for i in range(5):
        CH[(m, i)] = next(LETTERS)
CH[('shine', 0)] = '-'


def ellipse(cx, cy, rx, ry, mat, bulge=1.0, angle=0.0, ymin=None, ymax=None, shine=True):
    return dict(kind='ellipse', cx=cx, cy=cy, rx=rx, ry=ry, mat=mat, bulge=bulge, angle=math.radians(angle),
                ymin=ymin, ymax=ymax, shine=shine)


def rect(x0, y0, x1, y1, mat, light='cyl'):
    return dict(kind='rect', x0=x0, y0=y0, x1=x1, y1=y1, mat=mat, light=light)


def poly(pts, mat, light='cyl', stripes=None):
    return dict(kind='poly', pts=pts, mat=mat, light=light, stripes=stripes)


def capsule(x0, y0, x1, y1, r, mat):
    return dict(kind='capsule', a=(x0, y0), b=(x1, y1), r=r, mat=mat)


def inside_poly(pts, x, y):
    c = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def hit(s, x, y):
    k = s['kind']
    if k == 'ellipse':
        if s['ymin'] is not None and y < s['ymin']:
            return False
        if s['ymax'] is not None and y > s['ymax']:
            return False
        dx, dy = x - s['cx'], y - s['cy']
        ca, sa = math.cos(s['angle']), math.sin(s['angle'])
        u, v = dx * ca + dy * sa, -dx * sa + dy * ca
        return (u / s['rx']) ** 2 + (v / s['ry']) ** 2 <= 1
    if k == 'rect':
        return s['x0'] <= x <= s['x1'] and s['y0'] <= y <= s['y1']
    if k == 'poly':
        return inside_poly(s['pts'], x, y)
    if k == 'capsule':
        (ax, ay), (bx, by) = s['a'], s['b']
        t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
        return (x - ax - t * (bx - ax)) ** 2 + (y - ay - t * (by - ay)) ** 2 <= s['r'] ** 2
    return False


def lit(nx, ny):
    nz = math.sqrt(max(0.0, 1 - nx * nx - ny * ny))
    return nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]


def bounds_x(s):
    if s['kind'] == 'rect':
        return s['x0'], s['x1']
    xs = [p[0] for p in s['pts']]
    return min(xs), max(xs)


def shade(s, x, y):
    k = s['kind']
    if k == 'ellipse':
        dx, dy = x - s['cx'], y - s['cy']
        ca, sa = math.cos(s['angle']), math.sin(s['angle'])
        u, v = (dx * ca + dy * sa) / s['rx'], (-dx * sa + dy * ca) / s['ry']
        # back into screen space for the light direction
        nx, ny = u * ca - v * sa, u * sa + v * ca
        d = lit(nx * s['bulge'], ny * s['bulge'])
    elif k == 'capsule':
        (ax, ay), (bx, by) = s['a'], s['b']
        L = math.hypot(bx - ax, by - ay)
        px_, py_ = -(by - ay) / L, (bx - ax) / L
        off = ((x - ax) * px_ + (y - ay) * py_) / s['r']
        d = lit(off * px_ * .95, off * py_ * .95)
    else:
        x0, x1 = bounds_x(s)
        if s['light'] == 'cyl':
            d = lit(((x - (x0 + x1) / 2) / ((x1 - x0) / 2 + .8)) * .95, 0.1)
        else:  # 'top': lit by height, for flat layers seen from the side
            y0 = s['y0'] if k == 'rect' else min(p[1] for p in s['pts'])
            y1 = s['y1'] if k == 'rect' else max(p[1] for p in s['pts'])
            d = lit(-0.1, ((y - (y0 + y1) / 2) / ((y1 - y0) / 2 + .8)) * .9)
    i = 0 if d > .78 else 1 if d > .45 else 2 if d > .12 else 3
    return i, d


def render(shapes, extra=None):
    """shapes: back to front. Returns rows of letters."""
    owner = [[None] * S for _ in range(S)]
    for py in range(S):
        for px in range(S):
            votes = {}
            for sy in range(SS):
                for sx in range(SS):
                    x, y = px + (sx + .5) / SS, py + (sy + .5) / SS
                    top = None
                    for zi, s in enumerate(shapes):
                        if hit(s, x, y):
                            top = zi
                    votes[top] = votes.get(top, 0) + 1
            filled = {k: v for k, v in votes.items() if k is not None}
            if sum(filled.values()) * 2 >= SS * SS:
                owner[py][px] = max(filled, key=filled.get)
    grid = [['.'] * S for _ in range(S)]
    for py in range(S):
        for px in range(S):
            zi = owner[py][px]
            if zi is None:
                continue
            s = shapes[zi]
            x, y = px + .5, py + .5
            i, d = shade(s, x, y)
            if s['kind'] == 'poly' and s.get('stripes'):
                w, alt = s['stripes']
                if int((px - bounds_x(s)[0]) // w) % 2:
                    # same material: the stripe is a pleat, one step darker
                    grid[py][px] = CH[(alt, min(3, i + 1))] if alt == s['mat'] else CH[(alt, i)]
                    continue
            # contact shadow: next to a shape in front of this one
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                q = (px + dx, py + dy)
                if 0 <= q[0] < S and 0 <= q[1] < S and owner[q[1]][q[0]] is not None and owner[q[1]][q[0]] > zi \
                        and shapes[owner[q[1]][q[0]]]['mat'] != s['mat']:
                    i = 3
            if d > .93 and s.get('shine', True) and s['kind'] in ('ellipse', 'capsule'):
                grid[py][px] = '-'
            else:
                grid[py][px] = CH[(s['mat'], i)]
    if extra:
        for (x, y, ch) in extra:
            grid[y][x] = ch
    out = [r[:] for r in grid]
    for py in range(S):
        for px in range(S):
            if owner[py][px] is not None:
                continue
            st = [owner[py + dy][px + dx] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                  if 0 <= px + dx < S and 0 <= py + dy < S and owner[py + dy][px + dx] is not None]
            dg = [owner[py + dy][px + dx] for dx, dy in ((1, 1), (-1, -1), (1, -1), (-1, 1))
                  if 0 <= px + dx < S and 0 <= py + dy < S and owner[py + dy][px + dx] is not None]
            if st:
                out[py][px] = CH[(shapes[max(st)]['mat'], 4)]
            elif dg:
                out[py][px] = CH[(shapes[max(dg)]['mat'], 3)]
    return [''.join(r) for r in out]


ICONS = {
    'breakfast': ([  # fried egg
        ellipse(12, 13.5, 9.5, 6.5, 'cream', bulge=.45),
        ellipse(8, 10.5, 5, 4, 'cream', bulge=.45),
        ellipse(16.5, 16, 5, 3.6, 'cream', bulge=.45),
        ellipse(11.2, 12, 4.1, 3.7, 'yolk'),
    ], None),
    'lunch': ([  # sandwich, side view
        rect(3.5, 15.5, 20.5, 19.5, 'bread', light='top'),
        ellipse(6, 14.5, 3.2, 1.8, 'lettuce', bulge=.6, shine=False),
        ellipse(12, 14.8, 3.6, 1.8, 'lettuce', bulge=.6, shine=False),
        ellipse(18, 14.5, 3.2, 1.8, 'lettuce', bulge=.6, shine=False),
        rect(4, 11.5, 20, 13.8, 'tomato', light='top'),
        poly([(4.5, 10), (19.5, 10), (17.5, 12.6), (15, 11.4), (12, 13.2), (9, 11.4), (6.5, 12.6)], 'yolk', light='top'),
        ellipse(12, 10.2, 9.3, 5.6, 'bread', ymax=10.6),
    ], [(8, 6, '-'), (9, 6, '-')]),
    'dinner': ([  # drumstick
        capsule(13.5, 13.5, 18.8, 18.8, 1.5, 'bone'),
        ellipse(19.6, 17.2, 2.1, 2.1, 'bone'),
        ellipse(17.2, 19.6, 2.1, 2.1, 'bone'),
        ellipse(9.6, 9.6, 9.0, 5.7, 'meat', angle=45),
    ], None),
    'sides': ([  # salad bowl
        ellipse(7, 11, 4.2, 3.4, 'lettuce', bulge=.8),
        ellipse(17, 11, 4.2, 3.4, 'lettuce', bulge=.8),
        ellipse(12, 8.8, 4.6, 3.6, 'lettuce', bulge=.8),
        ellipse(9.6, 11.2, 2.1, 2.1, 'tomato'),
        ellipse(15, 9.6, 1.9, 1.9, 'tomato'),
        ellipse(12, 13, 10.5, 8.5, 'bowl', ymin=13),
    ], None),
    'snacks': ([  # popcorn bucket
        poly([(5, 10), (19, 10), (17, 22), (7, 22)], 'tomato', stripes=(3, 'cream')),
        ellipse(7, 9, 2.6, 2.4, 'cream'), ellipse(17, 9, 2.6, 2.4, 'cream'),
        ellipse(10, 7.2, 2.6, 2.4, 'cream'), ellipse(14.2, 7.4, 2.6, 2.4, 'cream'),
        ellipse(12, 4.6, 2.6, 2.4, 'cream'), ellipse(9.4, 10.2, 2.4, 2.2, 'cream'),
        ellipse(14.6, 10.4, 2.4, 2.2, 'cream'),
    ], None),
    'desserts': ([  # cupcake
        poly([(5.5, 13), (18.5, 13), (16.5, 22), (7.5, 22)], 'teal', stripes=(2, 'teal')),
        ellipse(12, 12.3, 7.6, 3.4, 'pink'),
        ellipse(12, 9.4, 5.8, 3.0, 'pink'),
        ellipse(12, 6.8, 3.8, 2.6, 'pink'),
        ellipse(13.4, 3.8, 2.2, 2.2, 'tomato'),
    ], [(8, 11, CH[('yolk', 1)]), (15, 10, CH[('bowl', 1)]), (11, 8, CH[('lettuce', 1)]), (16, 12, CH[('yolk', 1)])]),
    'drinks': ([  # juice glass, straw, orange slice
        capsule(13, 11, 17.5, 1.5, .95, 'tomato'),
        poly([(6.5, 6), (17.5, 6), (16.2, 21.5), (7.8, 21.5)], 'glass'),
        poly([(7.2, 9.5), (16.8, 9.5), (15.8, 20.8), (8.2, 20.8)], 'juice'),
        ellipse(17.5, 7.5, 3.2, 3.2, 'yolk', bulge=.5),
    ], [(8, 8, '-'), (8, 9, '-'), (8, 12, CH[('juice', 0)]), (8, 13, CH[('juice', 0)])]),
    'sauces': ([  # sauce bottle
        rect(7.5, 9.5, 16.5, 21.5, 'tomato'),
        ellipse(12, 10, 4.5, 2.6, 'tomato'),
        rect(10.4, 4.5, 13.6, 8.5, 'tomato'),
        rect(10, 2, 14, 5, 'cream'),
        rect(7.5, 13, 16.5, 18, 'cream'),
    ], [(11, 15, CH[('lettuce', 1)]), (12, 15, CH[('lettuce', 1)]), (13, 15, CH[('lettuce', 2)]), (11, 16, CH[('lettuce', 2)])]),
    'other': ([  # serving cloche
        ellipse(12, 19.5, 10.5, 2.4, 'silver', bulge=.4),
        ellipse(12, 18.2, 8.6, 9.5, 'silver', ymax=18.6),
        ellipse(12, 7.6, 1.8, 1.6, 'silver'),
    ], None),
}


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    art = {k: render(*v) for k, v in ICONS.items()}
    pal = {CH[k]: MATS[k[0]][k[1]] for k in CH if k[0] != 'shine'}
    pal['-'] = '#ffffff'
    for k, rows in art.items():
        print(k)
        print('\n'.join(rows))
    js = (
        "// Category icons, 24x24, generated by scripts/food-art.py (edit the shapes there and re-run).\n"
        "// 128-bit style like the logo: lit forms, hue-shifted ramps, selective outlines.\n"
        "// Food keeps its real colours whatever the theme; the tiles around it follow the theme.\n"
        f"export const FOOD_PAL = {json.dumps(pal)};\n"
        "export const FOOD_ART = {\n" +
        ''.join(f"  {k}: [\n" + ''.join(f"    '{r}',\n" for r in rows) + "  ],\n" for k, rows in art.items()) +
        "};\n\n"
        "// One <path> per colour keeps each icon small.\n"
        "export function foodIcon(key, size = 24) {\n"
        "  const rows = FOOD_ART[key] || FOOD_ART.other;\n"
        "  const runs = {};\n"
        "  rows.forEach((row, y) => {\n"
        "    for (let x = 0; x < row.length; ) {\n"
        "      let end = x + 1;\n"
        "      while (end < row.length && row[end] === row[x]) end++;\n"
        "      if (row[x] !== '.') (runs[row[x]] ||= []).push(`M${x} ${y}h${end - x}v1h${x - end}z`);\n"
        "      x = end;\n"
        "    }\n"
        "  });\n"
        "  const paths = Object.entries(runs).map(([c, d]) => `<path d=\"${d.join('')}\" fill=\"${FOOD_PAL[c]}\"/>`).join('');\n"
        "  return `<svg class=\"food\" viewBox=\"0 0 24 24\" width=\"${size}\" height=\"${size}\" shape-rendering=\"crispEdges\" aria-hidden=\"true\">${paths}</svg>`;\n"
        "}\n"
    )
    with open(os.path.join(here, '..', 'app', 'js', 'food-art.js'), 'w') as f:
        f.write(js)


if __name__ == '__main__':
    main()
