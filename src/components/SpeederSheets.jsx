import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { download, makePdf, planPdf, ringBounds, stripName } from './speederPdf'

// The ten cut sheets from the DXF, and a full-size, tiled print of one part.
// sheets.json is in inches with y pointing down (built by
// scripts/build_speeder_sheets.py from the cut-file DXF).

const ringPath = (r) => {
  let d = ''
  for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${r[i]} ${r[i + 1]}`
  return `${d}Z`
}
const partPath = (rings) => rings.map(ringPath).join('')
const linePath = (r) => {
  let d = ''
  for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${r[i]} ${r[i + 1]}`
  return d
}

/** A windshield panel's trim line, tab line, rivet holes and match ticks. `w` is the base line width. */
export function Marks({ m, w, labels = true }) {
  return (
    <g fill="none" pointerEvents="none">
      <path d={m.trim.map(linePath).join('')} stroke="#555" strokeWidth={w * 0.8} strokeDasharray={`${w * 5} ${w * 2.5}`} />
      <path
        d={m.tab.map(linePath).join('')}
        stroke="#c55a11"
        strokeWidth={w * 0.8}
        strokeDasharray={`${w * 8} ${w * 2} ${w * 1.5} ${w * 2}`}
      />
      {m.rivets.map(([x, y], i) => (
        <g key={i} stroke="#c55a11" strokeWidth={w * 0.6}>
          <circle cx={x} cy={y} r={3 / 32} />
          <path d={`M${x - 0.2} ${y}H${x + 0.2}M${x} ${y - 0.2}V${y + 0.2}`} />
        </g>
      ))}
      <path d={m.ticks.map(linePath).join('')} stroke="#1f4e79" strokeWidth={w} />
      {labels &&
        m.tickLabels.map(({ t, at }) => (
          <text key={t} x={at[0]} y={at[1]} fill="#1f4e79" fontSize="0.16" fontWeight="700" textAnchor="middle" dominantBaseline="middle">
            {t}
          </text>
        ))}
    </g>
  )
}

/** Lay the windshield panels out side by side for the cut sheets view */
function panelRow(panels) {
  const GAP = 2
  let x = 0
  let h = 0
  const placed = panels.map((p) => {
    const [minX, minY, maxX, maxY] = ringBounds(p.p[0])
    const at = { p, dx: x - minX, dy: -minY }
    x += maxX - minX + GAP
    h = Math.max(h, maxY - minY)
    return at
  })
  return { placed, w: x - GAP, h }
}

function saveSheetPdf(s, strip) {
  const blob = makePdf({
    shapes: s.parts.map((p) => ({ rings: p.p, label: p.n, at: p.l })),
    bounds: [0, 0, s.w, s.h],
    frame: [0, 0, s.w, s.h],
    title: `Sheet ${s.n} - full-size cut layout`,
    lines: [
      `${s.parts.length} parts: ${s.parts.map((p) => p.n).join(', ')} - 1/2" plywood, ${Math.round(s.w * 25.4)} x ${Math.round(s.h * 25.4)} mm sheet (dashed)`,
      'KC X-34 Landspeeder - dustinevans.net',
    ],
    strip,
  })
  const half = strip == null ? 'full-size' : stripName(planPdf([0, 0, s.w, s.h]), strip).replace(/\s+/g, '-')
  download(blob, `speeder-sheet-${s.n}-${half}.pdf`)
}

/** All ten sheets, stacked. Click a part to select it. */
export function SheetsView({ sheets, panels, selected, hidden, onSelect }) {
  const boxRef = useRef(null)
  const sheetRefs = useRef({})

  // Bring the selected part's sheet into view
  useEffect(() => {
    if (!selected || !sheets) return
    const s = sheets.find((sh) => sh.parts.some((p) => p.n === selected))
    const el = s ? sheetRefs.current[s.n] : panels?.some((p) => p.n === selected) && sheetRefs.current.W
    const box = boxRef.current
    if (!el || !box) return
    const top = el.offsetTop - box.offsetTop
    if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTo({ top: top - 8, behavior: 'smooth' })
    }
  }, [selected, sheets, panels])

  if (!sheets) return <div className="speeder__load mono">Loading the sheets…</div>

  return (
    <div className="speeder__sheets" ref={boxRef}>
      {sheets.map((s) => (
        <figure
          key={s.n}
          className="speeder__sheet"
          ref={(el) => {
            sheetRefs.current[s.n] = el
          }}
        >
          <figcaption className="mono">
            <span className="speeder__sheet-t">
              Sheet {s.n} <span>· {s.parts.length} parts · {s.parts.map((p) => p.n).join(', ')}</span>
            </span>
            {planPdf([0, 0, s.w, s.h]).strips.map((_, i, all) => (
              <button
                key={i}
                type="button"
                onClick={() => saveSheetPdf(s, all.length > 1 ? i : undefined)}
                title="Full size, at actual size, for a 36-inch wide-format printer. The halves overlap by 2 inches."
              >
                {all.length > 1
                  ? `${stripName(planPdf([0, 0, s.w, s.h]), i).replace(/ half$/, '').replace(/^./, (c) => c.toUpperCase())} half PDF`
                  : 'Full-size PDF'}
              </button>
            ))}
          </figcaption>
          <svg viewBox={`-0.5 -0.5 ${s.w + 1} ${s.h + 1}`} role="img" aria-label={`Sheet ${s.n}`}>
            <rect className="speeder__ply" x="0" y="0" width={s.w} height={s.h} rx="0.4" />
            {s.parts.map((p) => (
              <g
                key={p.n}
                className={`speeder__cut${selected === p.n ? ' is-on' : ''}${hidden.has(p.n) ? ' is-off' : ''}`}
                onClick={() => onSelect(p.n)}
              >
                <title>{p.n}</title>
                <path d={partPath(p.p)} fillRule="evenodd" />
                <text x={p.l[0]} y={p.l[1]}>
                  {p.n}
                </text>
              </g>
            ))}
          </svg>
        </figure>
      ))}
      {panels && <WindshieldSheet panels={panels} selected={selected} hidden={hidden} onSelect={onSelect} onRef={(el) => { sheetRefs.current.W = el }} />}
    </div>
  )
}

function WindshieldSheet({ panels, selected, hidden, onSelect, onRef }) {
  const { placed, w, h } = panelRow(panels)
  return (
    <figure
      className="speeder__sheet speeder__sheet--glass"
      ref={onRef}
    >
      <figcaption className="mono">
        <span className="speeder__sheet-t">
          Windshield <span>· 6 panels · 0.093″ clear polycarbonate · fits one 48″ × 96″ sheet · tap a panel to print it</span>
        </span>
        <a href="/projects/landspeeder/Speeder_Windshield_Pattern.pdf" download>
          Pattern PDF
        </a>
      </figcaption>
      <svg viewBox={`-1 -1 ${w + 2} ${h + 2}`} role="img" aria-label="Windshield panels">
        {placed.map(({ p, dx, dy }) => (
          <g
            key={p.n}
            transform={`translate(${dx} ${dy})`}
            className={`speeder__cut${selected === p.n ? ' is-on' : ''}${hidden.has(p.n) ? ' is-off' : ''}`}
            onClick={() => onSelect(p.n)}
          >
            <title>{p.n}</title>
            <path d={partPath(p.p)} />
            <Marks m={p} w={0.1} labels={false} />
            <text x={p.l[0]} y={p.l[1]}>
              {p.n}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  )
}

// ── Full-size print ─────────────────────────────────────────────────────

const PAPERS = {
  letter: { w: 8.5, h: 11, label: 'Letter', css: 'letter' },
  a4: { w: 8.27, h: 11.69, label: 'A4', css: 'A4' },
}
const MARGIN = 0.4 // page margin, inches (most printers can reach this)
const HEAD = 0.4 // header line above each tile
const OVER = 0.5 // overlap between neighbouring pages
const PAD = 0.3 // blank border around the part

const ROWS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const tileName = (r, c) => `${ROWS[r]}${c + 1}`

/** Split a part into overlapping page-sized tiles, picking the orientation that needs fewer pages. */
function planTiles(rings, paperKey) {
  const paper = PAPERS[paperKey]
  const outer = rings[0]
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (let i = 0; i < outer.length; i += 2) {
    minX = Math.min(minX, outer[i]); maxX = Math.max(maxX, outer[i])
    minY = Math.min(minY, outer[i + 1]); maxY = Math.max(maxY, outer[i + 1])
  }
  const bw = maxX - minX + 2 * PAD
  const bh = maxY - minY + 2 * PAD
  const fit = (len, page) => (len <= page ? 1 : Math.ceil((len - OVER) / (page - OVER)))
  const options = [false, true].map((landscape) => {
    const pw = landscape ? paper.h : paper.w
    const ph = landscape ? paper.w : paper.h
    const W = pw - 2 * MARGIN
    const H = ph - 2 * MARGIN - HEAD - 0.08
    const cols = fit(bw, W)
    const rows = fit(bh, H)
    return { landscape, W, H, cols, rows, count: cols * rows }
  })
  const best = options[1].count < options[0].count ? options[1] : options[0]
  const { W, H, cols, rows } = best
  // Centre the part in the area the tiles cover
  const totalW = cols * (W - OVER) + OVER
  const totalH = rows * (H - OVER) + OVER
  const x0 = (minX + maxX) / 2 - totalW / 2
  const y0 = (minY + maxY) / 2 - totalH / 2
  const tiles = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tiles.push({ r, c, name: tileName(r, c), x: x0 + c * (W - OVER), y: y0 + r * (H - OVER) })
    }
  }
  return { ...best, paper, x0, y0, totalW, totalH, tiles, size: [maxX - minX, maxY - minY] }
}

const fmtIn = (v) => {
  // to the nearest 1/16"
  const s = Math.round(v * 16)
  const whole = Math.floor(s / 16)
  let n = s % 16
  let d = 16
  while (n && n % 2 === 0) { n /= 2; d /= 2 }
  return n ? `${whole ? `${whole}-` : ''}${n}/${d}″` : `${whole}″`
}

/** Alignment lines (dashed, mid-overlap) and crosshairs, drawn in part coordinates. */
function Guides({ plan }) {
  const { x0, y0, totalW, totalH, cols, rows, W, H } = plan
  const els = []
  const cross = (x, y, k) =>
    els.push(
      <path key={k} d={`M${x - 0.25} ${y}H${x + 0.25}M${x} ${y - 0.25}V${y + 0.25}`} stroke="#000" strokeWidth="0.015" />,
    )
  for (let c = 1; c < cols; c++) {
    const x = x0 + c * (W - OVER) + OVER / 2
    els.push(<line key={`v${c}`} x1={x} y1={y0} x2={x} y2={y0 + totalH} stroke="#000" strokeWidth="0.015" strokeDasharray="0.15 0.1" />)
    for (let y = y0 + 1; y < y0 + totalH - 0.5; y += 2.5) cross(x, y, `vc${c}-${y}`)
  }
  for (let r = 1; r < rows; r++) {
    const y = y0 + r * (H - OVER) + OVER / 2
    els.push(<line key={`h${r}`} x1={x0} y1={y} x2={x0 + totalW} y2={y} stroke="#000" strokeWidth="0.015" strokeDasharray="0.15 0.1" />)
    for (let x = x0 + 1; x < x0 + totalW - 0.5; x += 2.5) cross(x, y, `hc${r}-${x}`)
  }
  return <g>{els}</g>
}

function Ruler() {
  // a 1-inch bar with 1/4" ticks, to check the print scale on every page
  return (
    <svg width="1.1in" height="0.22in" viewBox="-0.05 -0.05 1.1 0.22" className="speeder-print__ruler">
      <path d="M0 0.12H1M0 0V0.12M0.25 0.06V0.12M0.5 0.03V0.12M0.75 0.06V0.12M1 0V0.12" stroke="#000" strokeWidth="0.012" fill="none" />
    </svg>
  )
}

/** Letter / A4 picker for the print button */
export function PaperSelect({ value, onChange }) {
  return (
    <select aria-label="Paper size" value={value} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(PAPERS).map(([k, p]) => (
        <option key={k} value={k}>
          {p.label}
        </option>
      ))}
    </select>
  )
}

/** Print-only pages for one part, mounted on <body> while printing. */
export function PrintPart({ part, info, sheet, material, paperKey }) {
  const plan = planTiles(part.p, paperKey)
  const { W, H, cols, rows, tiles, paper, landscape } = plan
  const d = partPath(part.p)
  const pages = tiles.length
  const pw = landscape ? paper.h : paper.w
  const ph = landscape ? paper.w : paper.h
  const contentH = ph - 2 * MARGIN - 0.08

  // overview map, scaled to fit the page
  const mapW = W
  const mapH = Math.min(4.2, (plan.totalH / plan.totalW) * mapW)
  const k = Math.min(mapW / plan.totalW, mapH / plan.totalH)

  return createPortal(
    <div className="speeder-print">
      <style>{`@page { size: ${paper.css} ${landscape ? 'landscape' : 'portrait'}; margin: ${MARGIN}in; }`}</style>

      <section className="speeder-print__page" style={{ width: `${pw - 2 * MARGIN}in`, height: `${contentH}in` }}>
        <h1>
          {part.n} <span>full-size template</span>
        </h1>
        <p className="speeder-print__d">{info?.d}</p>
        <p>
          Overall {info?.sz || `${fmtIn(plan.size[0])} × ${fmtIn(plan.size[1])}`}
          {sheet ? ` · cut from sheet ${sheet}` : ''} · {material}
          · {pages} {pages === 1 ? 'page' : 'pages'} ({cols} across × {rows} down), {paper.label}{' '}
          {landscape ? 'landscape' : 'portrait'}
        </p>
        <svg
          width={`${plan.totalW * k}in`}
          height={`${plan.totalH * k}in`}
          viewBox={`${plan.x0} ${plan.y0} ${plan.totalW} ${plan.totalH}`}
          className="speeder-print__map"
        >
          <path d={d} fillRule="evenodd" fill="#e8e8e8" stroke="#000" strokeWidth={0.02 / k} />
          {part.trim && <Marks m={part} w={0.012 / k} labels={false} />}
          {tiles.map((t) => (
            <g key={t.name}>
              <rect x={t.x} y={t.y} width={W} height={H} fill="none" stroke="#888" strokeWidth={0.012 / k} />
              <text x={t.x + W / 2} y={t.y + H / 2} fontSize={0.32 / k} textAnchor="middle" dominantBaseline="middle" fill="#555">
                {t.name}
              </text>
            </g>
          ))}
        </svg>
        <div className="speeder-print__check">
          <div>
            <svg width="1in" height="1in" viewBox="0 0 1 1">
              <rect x="0.005" y="0.005" width="0.99" height="0.99" fill="none" stroke="#000" strokeWidth="0.01" />
            </svg>
            <span>1 inch</span>
          </div>
          <div>
            <svg width="50mm" height="50mm" viewBox="0 0 50 50">
              <rect x="0.25" y="0.25" width="49.5" height="49.5" fill="none" stroke="#000" strokeWidth="0.5" />
            </svg>
            <span>50 mm</span>
          </div>
          <ol>
            <li>Print at <b>100% / Actual size</b> (not “Fit to page”). Measure a square above: it must be exactly 1″ or 50 mm.</li>
            <li>Neighbouring pages overlap by 1/2″. Trim one page along its dashed line, lay it over the next so the cut edge sits on that page’s dashed line, and match up the + marks.</li>
            <li>Tape the pages together in the order shown on the map (rows A, B… top to bottom; columns 1, 2… left to right).</li>
            {part.trim ? (
              <>
                <li>Solid black is the cut line. Grey dashed is the finished bottom edge: leave the strip below it on and trim it to fit the hull.</li>
                <li>The orange dash-dot line marks the tab the next panel laps over. Orange circles are 3/16″ rivet holes; blue ticks (A1, B2…) line up with the same tick on the next panel.</li>
              </>
            ) : (
              <li>Solid lines are cut lines. Cut the inside windows too.</li>
            )}
          </ol>
        </div>
      </section>

      {tiles.map((t) => {
        const right = t.c < cols - 1, left = t.c > 0, down = t.r < rows - 1, up = t.r > 0
        return (
          <section key={t.name} className="speeder-print__page" style={{ width: `${pw - 2 * MARGIN}in`, height: `${contentH}in` }}>
            <header className="speeder-print__head" style={{ height: `${HEAD}in` }}>
              <b>{part.n} · page {t.name}</b>
              <span>
                {tiles.indexOf(t) + 1} of {pages} · {cols} across × {rows} down · print at 100%
              </span>
              <Ruler />
            </header>
            <svg width={`${W}in`} height={`${H}in`} viewBox={`${t.x} ${t.y} ${W} ${H}`} className="speeder-print__tile">
              {/* overlap bands */}
              {right && <rect x={t.x + W - OVER} y={t.y} width={OVER} height={H} fill="#eee" />}
              {left && <rect x={t.x} y={t.y} width={OVER} height={H} fill="#eee" />}
              {down && <rect x={t.x} y={t.y + H - OVER} width={W} height={OVER} fill="#eee" />}
              {up && <rect x={t.x} y={t.y} width={W} height={OVER} fill="#eee" />}
              <text x={t.x + W / 2} y={t.y + H / 2} fontSize="1.6" textAnchor="middle" dominantBaseline="middle" fill="#ececec" fontWeight="700">
                {t.name}
              </text>
              <Guides plan={plan} />
              <path d={d} fillRule="evenodd" fill="none" stroke="#000" strokeWidth="0.025" strokeLinejoin="round" />
              {part.trim && <Marks m={part} w={0.02} />}
              {/* neighbour labels */}
              <g fontSize="0.16" fill="#444">
                {right && <text x={t.x + W - OVER - 0.08} y={t.y + H / 2} textAnchor="end">{tileName(t.r, t.c + 1)} →</text>}
                {left && <text x={t.x + OVER + 0.08} y={t.y + H / 2}>← {tileName(t.r, t.c - 1)}</text>}
                {down && <text x={t.x + W / 2} y={t.y + H - OVER - 0.1} textAnchor="middle">↓ {tileName(t.r + 1, t.c)}</text>}
                {up && <text x={t.x + W / 2} y={t.y + OVER + 0.22} textAnchor="middle">↑ {tileName(t.r - 1, t.c)}</text>}
              </g>
              <rect x={t.x} y={t.y} width={W} height={H} fill="none" stroke="#bbb" strokeWidth="0.01" />
            </svg>
          </section>
        )
      })}
    </div>,
    document.body,
  )
}
