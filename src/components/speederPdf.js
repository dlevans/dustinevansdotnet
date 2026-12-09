// Writes a one-page, true-scale vector PDF of a part (or a whole sheet), for a
// print shop's wide-format printer. Shapes are in inches with y pointing down,
// as in sheets.json. No library: the PDF is small enough to write by hand.

const PT = 72 // points per inch
const M = { left: 0.75, right: 0.75, top: 1.1, bottom: 1.9 } // margins, inches
const MIN_W = 12 // so the heading and scale notes always fit

// Helvetica in WinAnsi: keep Latin-1, swap the few typographic marks we use
const pdfText = (s) =>
  String(s)
    .replace(/[″“”]/g, '"')
    .replace(/[′‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '?')
    .replace(/[\\()]/g, (c) => `\\${c}`)

const n = (v) => (Math.round(v * 1000) / 1000).toString()

/**
 * @param {object} o
 * @param {{ rings: number[][], label?: string, at?: number[] }[]} o.shapes  cut outlines (outer ring first)
 * @param {number[]} o.bounds  [minX, minY, maxX, maxY] of the drawing, inches
 * @param {string} o.title     big heading
 * @param {string[]} o.lines   smaller lines under the heading
 * @param {number[]} [o.frame] optional dashed rectangle [x, y, w, h] (the plywood sheet)
 * @returns {Blob}
 */
export function makePdf({ shapes, bounds, title, lines, frame }) {
  const [minX, minY, maxX] = bounds
  const [pageW, pageH] = pdfPageSize(bounds)
  const left = M.left + (pageW - (maxX - minX + M.left + M.right)) / 2 // centre narrow parts
  // drawing space: inches, y down, origin at the drawing's top-left
  const tx = (left - minX) * PT
  const ty = (pageH - M.top + minY) * PT

  const c = []
  // cut lines
  c.push('q', `${PT} 0 0 ${-PT} ${n(tx)} ${n(ty)} cm`, '0 0 0 RG 0.02 w 1 j 1 J')
  for (const { rings } of shapes) {
    for (const r of rings) {
      let s = `${n(r[0])} ${n(r[1])} m`
      for (let i = 2; i < r.length; i += 2) s += ` ${n(r[i])} ${n(r[i + 1])} l`
      c.push(`${s} h S`)
    }
  }
  if (frame) {
    const [x, y, w, h] = frame
    c.push('0.6 G 0.015 w [0.3 0.2] 0 d', `${n(x)} ${n(y)} ${n(w)} ${n(h)} re S`)
  }
  c.push('Q')

  // part labels inside the drawing (sheet PDFs)
  const toPage = (x, y) => [(x - minX + left) * PT, (pageH - (y - minY + M.top)) * PT]
  for (const { label, at } of shapes) {
    if (!label || !at) continue
    const [x, y] = toPage(at[0], at[1])
    c.push(`BT 0.35 g /F1 108 Tf ${n(x)} ${n(y)} Td (${pdfText(label)}) Tj ET`)
  }

  // heading in the top margin
  c.push(`BT 0 g /F2 26 Tf ${n(M.left * PT)} ${n((pageH - 0.55) * PT)} Td (${pdfText(title)}) Tj ET`)
  lines.forEach((line, i) => {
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

  const stream = c.join('\n')
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(pageW * PT)} ${n(pageH * PT)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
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

export const pdfPageSize = (bounds) => [
  Math.max(MIN_W, bounds[2] - bounds[0] + M.left + M.right),
  bounds[3] - bounds[1] + M.top + M.bottom,
]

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
