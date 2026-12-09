"""Build public/projects/landspeeder/windshield-pattern.json from the windshield pattern PDF.

Usage:  pip install pdfplumber
        python scripts/build_speeder_windshield.py path/to/Speeder_Windshield_Pattern.pdf

Pages 2-7 of the PDF are the full-size panels W1-W6. On each page the panel is
drawn with fixed colours, which is how the pieces are told apart:
  black 2.2pt          cut line (closed)
  grey dashed          finished bottom edge (trim line)
  orange dash-dot      tab line (the next panel laps over up to here)
  orange small circles rivet holes
  blue 1.4pt lines     match ticks, labelled A1, B2...
Output is in inches, relative to the cut line's top-left corner, y pointing
down, like sheets.json.
"""
import sys, json, pdfplumber

BLUE = (0.121569, 0.305882, 0.47451)
ORANGE = (0.772549, 0.352941, 0.066667)
GREY = (0.333333, 0.333333, 0.333333)
BLACK = (0.0, 0.0, 0.0)

src = sys.argv[1]
out_path = sys.argv[2] if len(sys.argv) > 2 else 'public/projects/landspeeder/windshield-pattern.json'
pdf = pdfplumber.open(src)
r3 = lambda v: round(v, 3)


def same(a, b):
    return a is not None and len(a) == len(b) and all(abs(x - y) < 1e-3 for x, y in zip(a, b))


panels = []
for page in pdf.pages[1:]:
    curves = page.curves
    cut = [c for c in curves if same(c['stroking_color'], BLACK) and abs(c['linewidth'] - 2.2) < 0.01]
    assert len(cut) == 1, len(cut)
    cut = cut[0]
    x0, y0 = cut['x0'], cut['top']
    tr = lambda p: [r3((p[0] - x0) / 72), r3((p[1] - y0) / 72)]
    flat = lambda pts: sum((tr(p) for p in pts), [])

    trim = [c for c in curves if same(c['stroking_color'], GREY) and c.get('dash') and c['dash'][0]]
    tab = [c for c in curves if same(c['stroking_color'], ORANGE) and abs(c['linewidth'] - 1.2) < 0.01]
    rivets = [c for c in curves if same(c['stroking_color'], ORANGE) and abs(c['linewidth'] - 1.0) < 0.01 and c['width'] < 20]
    ticks = [l for l in page.lines if same(l['stroking_color'], BLUE) and abs(l['linewidth'] - 1.4) < 0.01]

    words = page.extract_words(extra_attrs=['size', 'non_stroking_color'])
    name = next(w for w in words if w['size'] > 100)
    labels = [w for w in words if same(w['non_stroking_color'], BLUE) and abs(w['size'] - 11) < 0.1
              and len(w['text']) == 2 and w['text'][0] in 'ABCDE' and w['text'][1].isdigit()]
    mid = lambda w: tr(((w['x0'] + w['x1']) / 2, (w['top'] + w['bottom']) / 2))

    panels.append({
        'n': name['text'],
        'p': [flat(cut['pts'])],
        'l': mid(name),
        'trim': [flat(c['pts']) for c in trim],
        'tab': [flat(c['pts']) for c in tab],
        'rivets': [tr((c['x0'] + c['width'] / 2, c['top'] + c['height'] / 2)) for c in rivets],
        'ticks': [tr(l['pts'][0]) + tr(l['pts'][-1]) for l in ticks],
        'tickLabels': [{'t': w['text'], 'at': mid(w)} for w in labels],
    })

assert [p['n'] for p in panels] == ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'], [p['n'] for p in panels]
json.dump({'units': 'in', 'panels': panels}, open(out_path, 'w'), separators=(',', ':'))
print({p['n']: (len(p['rivets']), len(p['ticks']), len(p['tickLabels'])) for p in panels})
