// Writes a true-scale vector PDF of a part (or a whole sheet), for a print
// shop's wide-format printer. Shapes are in inches with y pointing down, as in
// sheets.json. No library: the PDF is small enough to write by hand.
//
// Wide-format printers take paper up to MAX_SIDE wide. A drawing whose page
// would be wider than that in both directions is split into overlapping
// strips (a 4x8 sheet becomes two 2x8 halves), one strip per PDF page.

const PT = 72 // points per inch
const M = { left: 0.75, right: 0.75, top: 1.1, bottom: 1.9 } // margins, inches
const MIN_W = 12 // so the heading and scale notes always fit
export const MAX_SIDE = 36 // widest paper the printer takes, inches
const OVERLAP = 2 // how much neighbouring strips share, inches

// Helvetica in WinAnsi: keep Latin-1, swap the few typographic marks we use
const pdfText = (s) =>
  String(s)
    .replace(/[″“”]/g, '"')
    .replace(/[′‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '?')
    .replace(/[\\()]/g, (c) => `\\${c}`)

const n = (v) => (Math.round(v * 1000) / 1000).toString()

const pageSize = ([minX, minY, maxX, maxY]) => [
  Math.max(MIN_W, maxX - minX + M.left + M.right),
  maxY - minY + M.top + M.bottom,
]

/**
 * How a drawing is split into pages: one page if it fits the printer,
 * otherwise strips across its shorter side, overlapping by OVERLAP.
 * Returns { axis: null | 'x' | 'y', bounds, strips: [bounds, ...], pages: [[w, h], ...] }
 */
export function planPdf(bounds) {
  const [w, h] = pageSize(bounds)
  if (Math.min(w, h) <= MAX_SIDE) return { axis: null, bounds, strips: [bounds], pages: [[w, h]] }
  const [minX, minY, maxX, maxY] = bounds
  // split the shorter side, so each strip keeps the long side whole
  const axis = h <= w ? 'y' : 'x'
  const len = axis === 'y' ? maxY - minY : maxX - minX
  const extra = axis === 'y' ? M.top + M.bottom : M.left + M.right
  let count = 2
  while ((len + (count - 1) * OVERLAP) / count + extra > MAX_SIDE) count++
  const step = (len - OVERLAP) / count // strips start this far apart
  const size = step + OVERLAP
  const strips = []
  for (let i = 0; i < count; i++) {
    const a = (axis === 'y' ? minY : minX) + i * step
    strips.push(axis === 'y' ? [minX, a, maxX, a + size] : [a, minY, a + size, maxY])
  }
  return { axis, bounds, strips, pages: strips.map(pageSize) }
}

/** 'top half', 'right half', 'strip 3 from the top'… */
export function stripName(plan, index) {
  const count = plan.strips.length
  if (plan.axis === 'y') return count === 2 ? ['top half', 'bottom half'][index] : `strip ${index + 1} from the top`
  if (plan.axis === 'x') return count === 2 ? ['left half', 'right half'][index] : `strip ${index + 1} from the left`
  return ''
}

/** One page's content stream: the drawing clipped to `strip`, plus heading and scale. */
function pageStream({ shapes, frame, strip, plan, index, title, lines }) {
  const [minX, minY, maxX, maxY] = strip
  const [pageW, pageH] = pageSize(strip)
  const left = M.left + (pageW - (maxX - minX + M.left + M.right)) / 2 // centre narrow parts
  const toPage = (x, y) => [(x - minX + left) * PT, (pageH - (y - minY + M.top)) * PT]
  const c = []

  // everything in the drawing is clipped to this strip
  const [cx, cy] = toPage(minX, maxY)
  c.push('q', `${n(cx)} ${n(cy)} ${n((maxX - minX) * PT)} ${n((maxY - minY) * PT)} re W n`)
  // drawing space: inches, y down
  c.push('q', `${PT} 0 0 ${-PT} ${n((left - minX) * PT)} ${n((pageH - M.top + minY) * PT)} cm`)

  // overlap bands and alignment guides between strips
  const { axis, strips, bounds: [fx0, fy0, fx1, fy1] } = plan
  for (let i = 1; i < strips.length; i++) {
    // the band two neighbouring strips share, and its centre line
    const [a, b] = axis === 'y' ? [strips[i][1], strips[i - 1][3]] : [strips[i][0], strips[i - 1][2]]
    const mid = (a + b) / 2
    let crosses = ''
    if (axis === 'y') {
      c.push(`0.93 g ${n(fx0)} ${n(a)} ${n(fx1 - fx0)} ${n(b - a)} re f`)
      c.push(`0.3 G 0.02 w [0.25 0.15] 0 d ${n(fx0)} ${n(mid)} m ${n(fx1)} ${n(mid)} l S [] 0 d`)
      for (let x = fx0 + 1; x <= fx1 - 0.5; x += 3) {
        crosses += `${n(x - 0.4)} ${n(mid)} m ${n(x + 0.4)} ${n(mid)} l ${n(x)} ${n(mid - 0.4)} m ${n(x)} ${n(mid + 0.4)} l `
      }
    } else {
      c.push(`0.93 g ${n(a)} ${n(fy0)} ${n(b - a)} ${n(fy1 - fy0)} re f`)
      c.push(`0.3 G 0.02 w [0.25 0.15] 0 d ${n(mid)} ${n(fy0)} m ${n(mid)} ${n(fy1)} l S [] 0 d`)
      for (let y = fy0 + 1; y <= fy1 - 0.5; y += 3) {
        crosses += `${n(mid - 0.4)} ${n(y)} m ${n(mid + 0.4)} ${n(y)} l ${n(mid)} ${n(y - 0.4)} m ${n(mid)} ${n(y + 0.4)} l `
      }
    }
    c.push(`0 G 0.02 w ${crosses}S`)
  }

  // cut lines
  c.push('0 0 0 RG 0.02 w 1 j 1 J')
  for (const { rings } of shapes) {
    for (const r of rings) {
      let s = `${n(r[0])} ${n(r[1])} m`
      for (let i = 2; i < r.length; i += 2) s += ` ${n(r[i])} ${n(r[i + 1])} l`
      c.push(`${s} h S`)
    }
  }
  // windshield marks: trim line, tab line, rivet holes, match ticks
  const poly = (r) => {
    let s = `${n(r[0])} ${n(r[1])} m`
    for (let i = 2; i < r.length; i += 2) s += ` ${n(r[i])} ${n(r[i + 1])} l`
    return `${s} S`
  }
  for (const { marks } of shapes) {
    if (!marks) continue
    c.push('0.33 G 0.017 w [0.11 0.055] 0 d', ...marks.trim.map(poly))
    c.push('0.77 0.35 0.07 RG 0.017 w [0.17 0.04 0.03 0.04] 0 d', ...marks.tab.map(poly), '[] 0 d')
    for (const [x, y] of marks.rivets) {
      const r = 3 / 32 // 3/16" rivet hole
      const k = r * 0.5523
      c.push(
        `${n(x + r)} ${n(y)} m ${n(x + r)} ${n(y + k)} ${n(x + k)} ${n(y + r)} ${n(x)} ${n(y + r)} c ` +
          `${n(x - k)} ${n(y + r)} ${n(x - r)} ${n(y + k)} ${n(x - r)} ${n(y)} c ` +
          `${n(x - r)} ${n(y - k)} ${n(x - k)} ${n(y - r)} ${n(x)} ${n(y - r)} c ` +
          `${n(x + k)} ${n(y - r)} ${n(x + r)} ${n(y - k)} ${n(x + r)} ${n(y)} c S`,
        `${n(x - 0.2)} ${n(y)} m ${n(x + 0.2)} ${n(y)} l ${n(x)} ${n(y - 0.2)} m ${n(x)} ${n(y + 0.2)} l S`,
      )
    }
    c.push('0.12 0.31 0.47 RG 0.02 w', ...marks.ticks.map(poly))
  }
  if (frame) {
    const [x, y, w, h] = frame
    c.push('0.6 G 0.015 w [0.3 0.2] 0 d', `${n(x)} ${n(y)} ${n(w)} ${n(h)} re S [] 0 d`)
  }
  c.push('Q')

  // part labels inside the drawing (sheet PDFs), still clipped
  for (const { label, at, marks } of shapes) {
    if (!label || !at) continue
    const [x, y] = toPage(at[0], at[1])
    c.push(`BT 0.35 g /F1 ${marks ? 72 : 108} Tf ${n(x)} ${n(y)} Td (${pdfText(label)}) Tj ET`)
  }
  for (const { marks } of shapes) {
    for (const { t, at } of marks?.tickLabels || []) {
      const [x, y] = toPage(at[0], at[1])
      c.push(`BT 0.12 0.31 0.47 rg /F2 11 Tf ${n(x - 8)} ${n(y - 4)} Td (${pdfText(t)}) Tj ET`)
    }
  }
  c.push('Q')

  // heading in the top margin
  const count = plan.strips.length
  const head = count > 1 ? `${title} - ${stripName(plan, index)} (${index + 1} of ${count})` : title
  const sub = [...lines]
  if (count > 1) {
    const dir = plan.axis === 'y' ? 'top and bottom' : 'left and right'
    sub.push(`One of ${count} pieces (${dir}) that overlap by ${OVERLAP} in (shaded). Trim one piece on the dashed line, lay it on the other so the cut edge sits on that piece's dashed line, and match the + marks.`)
  }
  c.push(`BT 0 g /F2 26 Tf ${n(M.left * PT)} ${n((pageH - 0.55) * PT)} Td (${pdfText(head)}) Tj ET`)
  sub.forEach((line, i) => {
    c.push(`BT 0.2 g /F1 12 Tf ${n(M.left * PT)} ${n((pageH - 0.8) * PT - i * 15)} Td (${pdfText(line)}) Tj ET`)
  })

  // 1-inch check square and a 4-inch ruler in the bottom margin
  const bx = M.left * PT
  const by = 0.5 * PT
  c.push('0 G 0.75 w', `${n(bx)} ${n(by)} ${PT} ${PT} re S`)
  c.push(`BT 0 g /F1 10 Tf ${n(bx + 0.15 * PT)} ${n(by + 0.45 * PT)} Td (1 inch) Tj ET`)
  const rx = bx + 1.5 * PT
  let ruler = `${n(rx)} ${n(by)} m ${n(rx + 4 * PT)} ${n(by)} l`
  for (let i = 0; i <= 16; i++) {
    const h = i % 4 === 0 ? 0.3 : i % 2 === 0 ? 0.18 : 0.1
    ruler += ` ${n(rx + i * 0.25 * PT)} ${n(by)} m ${n(rx + i * 0.25 * PT)} ${n(by + h * PT)} l`
  }
  c.push(`${ruler} S`)
  for (let i = 0; i <= 4; i++) c.push(`BT 0 g /F1 9 Tf ${n(rx + i * PT - 2.5)} ${n(by + 0.36 * PT)} Td (${i}) Tj ET`)
  c.push(
    `BT 0.2 g /F1 10 Tf ${n(rx + 4.4 * PT)} ${n(by + 0.55 * PT)} Td (Print at 100% / actual size. The square must measure exactly 1 inch.) Tj ET`,
    `BT 0.2 g /F1 10 Tf ${n(rx + 4.4 * PT)} ${n(by + 0.3 * PT)} Td (Page ${pdfText(fmtSize(pageW, pageH))}. Solid lines are cut lines.) Tj ET`,
  )
  return { w: pageW, h: pageH, stream: c.join('\n') }
}

/**
 * @param {object} o
 * @param {{ rings: number[][], label?: string, at?: number[], marks?: object }[]} o.shapes  cut outlines (outer
 *   ring first); marks are a windshield panel's trim/tab lines, rivets and ticks (windshield-pattern.json)
 * @param {number[]} o.bounds  [minX, minY, maxX, maxY] of the drawing, inches
 * @param {string} o.title     big heading
 * @param {string[]} o.lines   smaller lines under the heading
 * @param {number[]} [o.frame] optional dashed rectangle [x, y, w, h] (the plywood sheet)
 * @param {number} [o.strip]   for a drawing split into strips: make the PDF of this strip only
 * @returns {Blob}
 */
export function makePdf({ shapes, bounds, title, lines, frame, strip }) {
  const plan = planPdf(bounds)
  const which = strip == null ? plan.strips.map((_, i) => i) : [strip]
  const pages = which.map((index) => pageStream({ shapes, frame, strip: plan.strips[index], plan, index, title, lines }))

  // objects: 1 catalog, 2 pages, 3-4 fonts, then a page + content per page
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]
  pages.forEach((p, i) => {
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.w * PT)} ${n(p.h * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${p.stream.length} >>\nstream\n${p.stream}\nendstream`,
    )
  })
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'
  const offsets = []
  objs.forEach((o, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`

  const bytes = new Uint8Array(pdf.length)
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff
  return new Blob([bytes], { type: 'application/pdf' })
}

/** Inches to a readable size, to the nearest 1/8": 58-3/8" x 21" */
export function fmtSize(w, h) {
  const f = (v) => {
    const s = Math.round(v * 8)
    const whole = Math.floor(s / 8)
    let num = s % 8
    let den = 8
    while (num && num % 2 === 0) { num /= 2; den /= 2 }
    return num ? `${whole}-${num}/${den}"` : `${whole}"`
  }
  return `${f(w)} x ${f(h)}`
}

/** Bounding box of a part's outer ring */
export function ringBounds(outer) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (let i = 0; i < outer.length; i += 2) {
    minX = Math.min(minX, outer[i]); maxX = Math.max(maxX, outer[i])
    minY = Math.min(minY, outer[i + 1]); maxY = Math.max(maxY, outer[i + 1])
  }
  return [minX, minY, maxX, maxY]
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
