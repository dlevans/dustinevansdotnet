import { useEffect, useRef, useState } from 'react'
import { PaperSelect, PrintPart, SheetsView } from './SpeederSheets'
import { MAX_SIDE, download, fmtSize, makePdf, planPdf, ringBounds, stripName } from './speederPdf'

// Interactive 3D viewer of the landspeeder's plywood waffle frame, with the
// original speeder model as a skin that can be painted, see-through, or peeled
// back with a cutaway slider. Three.js is loaded only when the viewer scrolls
// near the screen, so it never weighs down the rest of the site.

const DATA = '/projects/landspeeder'
const GROUP_COL = {
  Stations: 0xd4a96f, Ribs: 0xe8c898, 'Splice plates': 0xa8743f, 'Pylon doublers': 0xa8743f,
  'Cockpit deck': 0xb98a55, 'Top engine': 0xd9a066, 'Left engine pod': 0xc99560, 'Right engine pod': 0xc99560,
}
const SKIN_LOOK = {
  Hull: { paint: 0xe9e4d8, rough: 0.55, metal: 0.05 },
  Engines: { paint: 0x8e959c, rough: 0.4, metal: 0.55 },
  Seats: { paint: 0x8a4a2e, rough: 0.8, metal: 0 },
  Windshield: { paint: 0xa9d4ea, rough: 0.1, metal: 0, glass: true },
}
const SKINS = [['off', 'Off'], ['ghost', 'See-through'], ['paint', 'Painted']]
const VIEWS = [['iso', '3/4 view'], ['side', 'Side'], ['top', 'Top'], ['front', 'Front']]
const FACTS = [
  ['15′ 2″', 'long'], ['9′ 2″', 'wide with engines'], ['42', 'plywood parts'], ['1/2″', 'plywood, 10 sheets'],
  ['6', 'windshield panels'],
]
const PLY = '1/2″ plywood'
const GLASS = '0.093″ clear polycarbonate'

export default function SpeederViewer() {
  const rootRef = useRef(null)
  const stageRef = useRef(null)
  const tipRef = useRef(null)
  const api = useRef(null) // three.js scene handles, set once loaded
  const [status, setStatus] = useState('idle') // idle | loading | ready | error
  const [groups, setGroups] = useState([]) // [{ g, parts: [{ n, d, sz }] }]
  const [hidden, setHidden] = useState(() => new Set())
  const [selected, setSelected] = useState(null)
  const [skin, setSkin] = useState('paint')
  const [cut, setCut] = useState(50)
  const [mode, setMode] = useState('3d') // 3d | sheets
  const [sheets, setSheets] = useState(null)
  const [panels, setPanels] = useState(null) // flat windshield patterns
  const [paper, setPaper] = useState('letter')
  const [printing, setPrinting] = useState(null) // part name while the print dialog is open

  // Start loading when the viewer comes near the screen; build the scene once.
  useEffect(() => {
    const root = rootRef.current
    const stage = stageRef.current
    let disposed = false
    let cleanup = () => {}

    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        io.disconnect()
        setStatus('loading')
        fetch(`${DATA}/sheets.json`)
          .then((r) => r.json())
          .then((j) => !disposed && setSheets(j.sheets))
          .catch((err) => console.error(err))
        fetch(`${DATA}/windshield-pattern.json`)
          .then((r) => r.json())
          .then((j) => !disposed && setPanels(j.panels))
          .catch((err) => console.error(err))
        build()
          .then((c) => {
            if (disposed) return c()
            cleanup = c
          })
          .catch((err) => {
            console.error(err)
            if (!disposed) setStatus('error')
          })
      },
      { rootMargin: '300px' },
    )
    io.observe(root)

    async function build() {
      const [THREE, { OrbitControls }, data, glass, bin] = await Promise.all([
        import('three'),
        import('three/examples/jsm/controls/OrbitControls.js'),
        fetch(`${DATA}/parts.json`).then((r) => r.json()),
        fetch(`${DATA}/windshield.json`).then((r) => r.json()),
        fetch(`${DATA}/skin.json`)
          .then((r) => r.json())
          .then((j) => Uint8Array.from(atob(j.b64), (c) => c.charCodeAt(0)).buffer),
      ])
      if (disposed) return () => {}

      // Match the look of the original (three r128) viewer: hex colours used
      // as-is, and light intensities in the old units.
      THREE.ColorManagement.enabled = false
      const L = Math.PI

      const renderer = new THREE.WebGLRenderer({ antialias: true })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      renderer.localClippingEnabled = true
      renderer.outputColorSpace = THREE.SRGBColorSpace
      stage.prepend(renderer.domElement)

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(38, 1, 50, 60000)
      camera.up.set(0, 0, 1)
      const controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.maxPolarAngle = Math.PI * 0.495
      controls.minDistance = 1200
      controls.maxDistance = 22000

      // Desert dusk sky, to sit with the site's dark theme
      const c = document.createElement('canvas')
      c.width = 4
      c.height = 256
      const g = c.getContext('2d')
      const gr = g.createLinearGradient(0, 0, 0, 256)
      gr.addColorStop(0, '#1b2440')
      gr.addColorStop(0.62, '#5a4a6a')
      gr.addColorStop(1, '#c9875a')
      g.fillStyle = gr
      g.fillRect(0, 0, 4, 256)
      const skyTex = new THREE.CanvasTexture(c)
      skyTex.colorSpace = THREE.SRGBColorSpace
      scene.background = skyTex

      scene.add(new THREE.HemisphereLight(0xdfeeff, 0xc9a877, 0.6 * L))
      const sun = new THREE.DirectionalLight(0xfff1dd, 0.9 * L)
      sun.castShadow = true
      sun.shadow.mapSize.set(2048, 2048)
      Object.assign(sun.shadow.camera, { left: -4200, right: 4200, top: 4200, bottom: -4200, near: 100, far: 16000 })
      sun.shadow.bias = -0.0004
      scene.add(sun, sun.target)
      const ground = new THREE.Mesh(new THREE.CircleGeometry(16000, 64), new THREE.ShadowMaterial({ opacity: 0.35 }))
      ground.receiveShadow = true
      ground.position.z = -2
      scene.add(ground)

      // Plywood parts: each is a flat outline (with holes) extruded to the sheet thickness
      const parts = []
      const byName = {}
      const groupMap = new Map()
      for (const p of data.parts) {
        const shapes = p.p.map(([ext, ...holes]) => {
          const s = new THREE.Shape()
          for (let i = 0; i < ext.length; i += 2) i ? s.lineTo(ext[i], ext[i + 1]) : s.moveTo(ext[i], ext[i + 1])
          for (const h of holes) {
            const path = new THREE.Path()
            for (let i = 0; i < h.length; i += 2) i ? path.lineTo(h[i], h[i + 1]) : path.moveTo(h[i], h[i + 1])
            s.holes.push(path)
          }
          return s
        })
        const geo = new THREE.ExtrudeGeometry(shapes, { depth: data.T, bevelEnabled: false })
        geo.translate(0, 0, -data.T / 2)
        const u = new THREE.Vector3(...p.u)
        const v = new THREE.Vector3(...p.v)
        const n = new THREE.Vector3().crossVectors(u, v)
        geo.applyMatrix4(new THREE.Matrix4().makeBasis(u, v, n).setPosition(...p.O))
        geo.computeVertexNormals()
        const tint = new THREE.Color(GROUP_COL[p.g] || 0xd9b382).offsetHSL(0, 0, (Math.random() - 0.5) * 0.04)
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: tint, roughness: 0.85, metalness: 0 }))
        mesh.castShadow = mesh.receiveShadow = true
        mesh.add(
          new THREE.LineSegments(
            new THREE.EdgesGeometry(geo, 35),
            new THREE.LineBasicMaterial({ color: 0x5a3d22, transparent: true, opacity: 0.55 }),
          ),
        )
        mesh.userData = { n: p.n, d: p.d, sz: p.sz }
        scene.add(mesh)
        parts.push(mesh)
        byName[p.n] = mesh
        if (!groupMap.has(p.g)) groupMap.set(p.g, [])
        groupMap.get(p.g).push({ n: p.n, d: p.d, sz: p.sz })
      }

      // Windshield: six clear polycarbonate panels, each a curved triangle mesh
      // outlined along its open edges. They replace the skin's own windshield.
      for (const p of glass) {
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3))
        geo.setIndex(p.idx)
        geo.computeVertexNormals()
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color: 0xa9d4ea, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.38,
            depthWrite: false, side: THREE.DoubleSide,
          }),
        )
        mesh.renderOrder = 3
        const count = new Map()
        for (let f = 0; f < p.idx.length; f += 3) {
          for (let k = 0; k < 3; k++) {
            const a = p.idx[f + k]
            const b = p.idx[f + ((k + 1) % 3)]
            const key = a < b ? `${a}_${b}` : `${b}_${a}`
            count.set(key, (count.get(key) || 0) + 1)
          }
        }
        const seg = []
        for (const [key, c] of count) {
          if (c !== 1) continue
          for (const v of key.split('_')) seg.push(p.pos[v * 3], p.pos[v * 3 + 1], p.pos[v * 3 + 2])
        }
        const edge = new THREE.BufferGeometry()
        edge.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3))
        mesh.add(new THREE.LineSegments(edge, new THREE.LineBasicMaterial({ color: 0x2b4a63 })))
        mesh.userData = { n: p.n, d: p.d, sz: p.sz }
        scene.add(mesh)
        parts.push(mesh)
        byName[p.n] = mesh
        if (!groupMap.has(p.g)) groupMap.set(p.g, [])
        groupMap.get(p.g).push({ n: p.n, d: p.d, sz: p.sz })
      }

      // Skin: the original speeder model, stored as int16 triangles in mm
      const cutPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)
      const q = new Int16Array(bin)
      const skins = data.skin.filter((s) => s.name !== 'Windshield').map((s) => {
        const pos = new Float32Array(s.count * 3)
        for (let i = 0; i < s.count * 3; i++) pos[i] = q[s.start * 3 + i]
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
        geo.computeVertexNormals()
        const mat = new THREE.MeshStandardMaterial({
          side: THREE.DoubleSide, flatShading: true, clippingPlanes: [cutPlane], clipShadows: true,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.receiveShadow = true
        mesh.renderOrder = 2
        scene.add(mesh)
        return { name: s.name, mesh }
      })

      const b = data.bounds
      const world = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]))
      const center = world.getCenter(new THREE.Vector3())
      const size = world.getSize(new THREE.Vector3())
      center.z = size.z * 0.35
      sun.target.position.copy(center)
      sun.position.set(center.x - 3000, center.y - 4000, 6500)

      const view = (kind) => {
        const d = Math.max(size.x, size.y) * (camera.aspect < 1 ? 1.6 : 1.22)
        const k = center
        const pos = {
          iso: [k.x - d * 0.75, k.y - d * 0.55, k.z + d * 0.55],
          side: [k.x - d * 1.1, k.y, k.z + d * 0.12],
          top: [k.x, k.y - 1, k.z + d * 1.25],
          front: [k.x, k.y - d * 1.05, k.z + d * 0.18],
        }[kind]
        camera.position.set(...pos)
        controls.target.copy(center)
        controls.update()
      }
      const setSkinMode = (mode) => {
        for (const s of skins) {
          const look = SKIN_LOOK[s.name]
          const m = s.mesh.material
          s.mesh.visible = mode !== 'off'
          if (mode === 'ghost') {
            m.color.set(0xdfeefa)
            Object.assign(m, { opacity: 0.16, transparent: true, depthWrite: false, metalness: 0, roughness: 0.3 })
            s.mesh.castShadow = false
          } else {
            m.color.set(look.paint)
            Object.assign(m, {
              opacity: look.glass ? 0.35 : 1, transparent: !!look.glass, depthWrite: !look.glass,
              metalness: look.metal, roughness: look.rough,
            })
            s.mesh.castShadow = !look.glass
          }
          m.needsUpdate = true
        }
      }
      const setCutaway = (pct) => {
        cutPlane.constant = -(world.min.x + (pct / 100) * (world.max.x - world.min.x))
      }

      // Picking: a click or tap without dragging selects; mouse hover shows the name
      const ray = new THREE.Raycaster()
      const ptr = new THREE.Vector2()
      const pick = (ev) => {
        const r = renderer.domElement.getBoundingClientRect()
        ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
        ray.setFromCamera(ptr, camera)
        const hit = ray.intersectObjects(parts.filter((m) => m.visible), false)[0]
        return hit ? hit.object.userData.n : null
      }
      let down = null
      const onDown = (e) => { down = [e.clientX, e.clientY] }
      const onUp = (e) => {
        if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) {
          const n = pick(e)
          setSelected((cur) => (n && n !== cur ? n : null))
        }
        down = null
      }
      const tip = tipRef.current
      const onMove = (e) => {
        if (e.pointerType !== 'mouse' || e.buttons) {
          tip.style.display = 'none'
          return
        }
        const n = pick(e)
        const r = stage.getBoundingClientRect()
        if (n) {
          tip.textContent = n
          tip.style.left = `${e.clientX - r.left}px`
          tip.style.top = `${e.clientY - r.top}px`
          tip.style.display = 'block'
          renderer.domElement.style.cursor = 'pointer'
        } else {
          tip.style.display = 'none'
          renderer.domElement.style.cursor = ''
        }
      }
      const onLeave = () => { tip.style.display = 'none' }
      const el = renderer.domElement
      el.addEventListener('pointerdown', onDown)
      el.addEventListener('pointerup', onUp)
      el.addEventListener('pointermove', onMove)
      el.addEventListener('pointerleave', onLeave)

      const resize = () => {
        const w = stage.clientWidth
        const h = stage.clientHeight
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
      }
      const ro = new ResizeObserver(resize)
      ro.observe(stage)
      resize()
      view('iso')

      // Only render while the viewer is on screen
      let paused = false
      const loop = () => {
        if (paused) return
        controls.update()
        renderer.render(scene, camera)
      }
      const vis = new IntersectionObserver(([e]) => renderer.setAnimationLoop(e.isIntersecting ? loop : null))
      vis.observe(stage)

      const showParts = (hiddenSet) => {
        for (const m of parts) m.visible = !hiddenSet.has(m.userData.n)
      }
      const highlight = (name, on) => {
        const m = byName[name].material
        m.emissive.set(on ? 0xff6a13 : 0x000000)
        m.emissiveIntensity = 0.45
      }
      const setPaused = (p) => { paused = p }
      api.current = { view, setSkinMode, setCutaway, showParts, highlight, setPaused }
      setGroups([...groupMap].map(([g, list]) => ({ g, parts: list })))
      setStatus('ready')

      return () => {
        api.current = null
        vis.disconnect()
        ro.disconnect()
        renderer.setAnimationLoop(null)
        el.removeEventListener('pointerdown', onDown)
        el.removeEventListener('pointerup', onUp)
        el.removeEventListener('pointermove', onMove)
        el.removeEventListener('pointerleave', onLeave)
        controls.dispose()
        scene.traverse((o) => {
          o.geometry?.dispose()
          o.material?.dispose()
        })
        skyTex.dispose()
        renderer.dispose()
        el.remove()
      }
    }

    return () => {
      disposed = true
      io.disconnect()
      cleanup()
    }
  }, [])

  // Keep the scene in step with the controls
  useEffect(() => {
    if (status === 'ready') api.current.setSkinMode(skin)
  }, [status, skin])
  useEffect(() => {
    if (status === 'ready') api.current.setPaused(mode !== '3d')
  }, [status, mode])
  useEffect(() => {
    if (!printing) return
    document.body.classList.add('speeder-printing')
    const done = () => setPrinting(null)
    window.addEventListener('afterprint', done)
    const t = setTimeout(() => window.print(), 60)
    return () => {
      clearTimeout(t)
      window.removeEventListener('afterprint', done)
      document.body.classList.remove('speeder-printing')
    }
  }, [printing])
  useEffect(() => {
    if (status === 'ready') api.current.setCutaway(cut)
  }, [status, cut])
  useEffect(() => {
    if (status !== 'ready') return
    api.current.showParts(hidden)
  }, [status, hidden])
  useEffect(() => {
    if (status !== 'ready' || !selected) return
    api.current.highlight(selected, true)
    return () => api.current?.highlight(selected, false)
  }, [status, selected])

  const sel = selected && groups.flatMap((g) => g.parts).find((p) => p.n === selected)
  // Where a part's flat template is: a plywood sheet, or the windshield pattern
  const onSheet = (n) => {
    if (!n) return null
    for (const s of sheets || []) {
      const p = s.parts.find((q) => q.n === n)
      if (p) return { sheet: s.n, part: p, material: PLY }
    }
    const p = panels?.find((q) => q.n === n)
    return p ? { sheet: null, part: p, material: GLASS } : null
  }
  const selSheet = onSheet(selected)
  const selPdf = selSheet && planPdf(ringBounds(selSheet.part.p[0]))
  const savePartPdf = (strip) => {
    const { part, sheet } = selSheet
    const glassPanel = !!part.trim
    const blob = makePdf({
      shapes: [glassPanel ? { rings: part.p, label: part.n, at: part.l, marks: part } : { rings: part.p }],
      bounds: ringBounds(part.p[0]),
      title: `${part.n} - full-size ${glassPanel ? 'pattern' : 'template'}`,
      lines: glassPanel
        ? [
            sel.d,
            `Overall ${sel.sz} - drawn looking at the OUTSIDE face, top edge toward the driver - KC X-34 Landspeeder - dustinevans.net`,
            'Grey dashed = finished bottom edge (trim to fit the hull). Orange dash-dot = tab the next panel laps over. Orange circles = 3/16" rivet holes. Blue ticks match the next panel.',
          ]
        : [
            sel.d,
            `Overall ${sel.sz} - cut from sheet ${sheet} of 1/2" plywood - KC X-34 Landspeeder - dustinevans.net`,
          ],
      strip,
    })
    const half = strip == null ? 'full-size' : stripName(selPdf, strip).replace(/\s+/g, '-')
    download(blob, `speeder-${part.n}-${half}.pdf`)
  }
  const printJob = onSheet(printing)

  const toggle = (n) => {
    const next = new Set(hidden)
    if (next.has(n)) {
      next.delete(n)
      setSelected(n)
    } else {
      next.add(n)
      if (selected === n) setSelected(null)
    }
    setHidden(next)
  }
  const setGroup = (list, on) => {
    const next = new Set(hidden)
    for (const p of list) on ? next.delete(p.n) : next.add(p.n)
    setHidden(next)
    if (!on && list.some((p) => p.n === selected)) setSelected(null)
  }
  const allNames = () => groups.flatMap((g) => g.parts.map((p) => p.n))

  return (
    <div className="speeder" ref={rootRef}>
      <div className="speeder__top">
        <h2 className="speeder__title">Explore the frame</h2>
        <div className="speeder__facts">
          {FACTS.map(([fig, label]) => (
            <span key={label}>
              <b>{fig}</b> {label}
            </span>
          ))}
        </div>
        <div className="speeder__tabs" role="group" aria-label="View">
          <button type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>3D frame</button>
          <button type="button" aria-pressed={mode === 'sheets'} onClick={() => setMode('sheets')}>Cut sheets</button>
        </div>
      </div>

      <div className="speeder__stage" ref={stageRef}>
        {status !== 'ready' && (
          <div className="speeder__load mono">
            {status === 'error' ? 'The model could not load. Reload the page to try again.' : 'Loading the frame…'}
          </div>
        )}
        {mode === '3d' && <div className="speeder__hint mono">Drag to orbit · scroll or pinch to zoom · tap a part</div>}
        <div className="speeder__views" hidden={mode !== '3d'}>
          {VIEWS.map(([v, label]) => (
            <button key={v} type="button" disabled={status !== 'ready'} onClick={() => api.current?.view(v)}>
              {label}
            </button>
          ))}
        </div>
        <div className="speeder__tip" ref={tipRef} />
        {mode === 'sheets' && (
          <SheetsView
            sheets={sheets}
            panels={panels}
            selected={selected}
            hidden={hidden}
            onSelect={(n) => setSelected((cur) => (cur === n ? null : n))}
          />
        )}
      </div>

      <aside className="speeder__panel">
        <section hidden={mode !== '3d'}>
          <h3>Skin</h3>
          <div className="speeder__seg" role="group" aria-label="Skin">
            {SKINS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={skin === k} onClick={() => setSkin(k)}>
                {label}
              </button>
            ))}
          </div>
          <div className="speeder__row">
            <label htmlFor="speeder-cut">Cutaway</label>
            <input
              id="speeder-cut"
              type="range"
              min="0"
              max="100"
              value={cut}
              disabled={skin === 'off'}
              onChange={(e) => setCut(+e.target.value)}
            />
          </div>
          <p className="speeder__note">
            The skin is the original speeder model. Slide to peel it back and compare it with the plywood inside.
          </p>
        </section>

        {sel && (
          <section className="speeder__sel">
            <div className="speeder__sel-n">{sel.n}</div>
            <p>{sel.d}</p>
            <div className="speeder__note">
              Overall {sel.sz}
              {selSheet?.sheet && ` · cut from sheet ${selSheet.sheet}`}
            </div>
            <div className="speeder__btns">
              <button type="button" className="speeder__btn" onClick={() => toggle(sel.n)}>Hide</button>
              <button
                type="button"
                className="speeder__btn"
                onClick={() => setHidden(new Set(allNames().filter((n) => n !== sel.n)))}
              >
                Show only this
              </button>
              <button type="button" className="speeder__btn" onClick={() => setSelected(null)}>Deselect</button>
            </div>
            {selSheet && (
              <div className="speeder__print">
                <button type="button" className="speeder__btn speeder__btn--go" onClick={() => setPrinting(sel.n)}>
                  Print on pages
                </button>
                <PaperSelect value={paper} onChange={setPaper} />
              </div>
            )}
            {selSheet && (
              <>
                {selPdf.pages.length === 1 ? (
                  <button type="button" className="speeder__btn speeder__btn--wide" onClick={() => savePartPdf()}>
                    Save one-sheet PDF
                  </button>
                ) : (
                  <div className="speeder__btns">
                    {selPdf.strips.map((_, i) => (
                      <button key={i} type="button" className="speeder__btn speeder__btn--half" onClick={() => savePartPdf(i)}>
                        {stripName(selPdf, i).replace(/^./, (c) => c.toUpperCase())} PDF
                      </button>
                    ))}
                  </div>
                )}
                <div className="speeder__note">
                  {selPdf.pages.length === 1
                    ? `One ${fmtSize(...selPdf.pages[0])} page`
                    : `Too big for one sheet, so it comes as ${selPdf.pages.length} PDFs, ${fmtSize(...selPdf.pages[0])} each, that overlap by 2″`}{' '}
                  at actual size, for a print shop’s wide-format printer (up to {MAX_SIDE}″ wide). The button above
                  prints it on Letter or A4 pages to tape together.
                </div>
              </>
            )}
          </section>
        )}

        <section>
          <h3>Parts</h3>
          <div className="speeder__btns">
            <button type="button" className="speeder__btn" onClick={() => setHidden(new Set())}>Show all</button>
            <button
              type="button"
              className="speeder__btn"
              onClick={() => {
                setHidden(new Set(allNames()))
                setSelected(null)
              }}
            >
              Hide all
            </button>
          </div>
          {groups.map(({ g, parts }) => {
            const on = parts.filter((p) => !hidden.has(p.n)).length
            const id = `speeder-g-${g.replace(/\W/g, '')}`
            return (
              <div className="speeder__grp" key={g}>
                <div className="speeder__grp-h">
                  <input
                    type="checkbox"
                    id={id}
                    checked={on === parts.length}
                    ref={(el) => {
                      if (el) el.indeterminate = on > 0 && on < parts.length
                    }}
                    onChange={(e) => setGroup(parts, e.target.checked)}
                  />
                  <label htmlFor={id}>{g}</label>
                  <span className="speeder__count">{parts.length}</span>
                </div>
                <div className="speeder__chips">
                  {parts.map((p) => (
                    <button
                      key={p.n}
                      type="button"
                      className={`speeder__chip${selected === p.n ? ' is-on' : ''}`}
                      aria-pressed={!hidden.has(p.n)}
                      title={p.d}
                      onClick={() => toggle(p.n)}
                    >
                      {p.n}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          <p className="speeder__note" style={{ marginTop: 12 }}>
            Ribs run front to back (L1 on the right side to L5 on the left), stations cross the hull from the nose
            (S1) back. Long ribs are spliced, so they come in pieces A, B and C. Windshield panels run W1 on the right
            to W6 on the left.
          </p>
        </section>
      </aside>
      {printJob && (
        <PrintPart
          part={printJob.part}
          sheet={printJob.sheet}
          material={printJob.material}
          info={groups.flatMap((g) => g.parts).find((p) => p.n === printing)}
          paperKey={paper}
        />
      )}
    </div>
  )
}
