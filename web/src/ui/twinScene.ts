/** The 3D plant. Plain three.js with no React inside: the component feeds it data and gets clicks and label positions back. */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { box, buildMachine, cyl, MAT, type Built } from './models'

export type TwinMachine = { id: string; kind: string; state: 'healthy' | 'warning' | 'critical' | 'maintenance'; status: 'Running' | 'Stopped' | 'In maintenance' | 'Idle'; level: number }
export type TwinLine = { id: string; title: string; sub: string; flowing: boolean; makers: number; machines: TwinMachine[] }
export type TwinData = { key: string; lines: TwinLine[]; mode: 'health' | 'energy' | 'downtime'; hour: number; open: boolean }
const COLOR = { healthy: '#35d07f', warning: '#ffb020', critical: '#ff3b3b', maintenance: '#4d9bff' }
/** Comes out of tone mapping as the page's own #0e1822. */
const BACK = '#222c35'
const PITCH = 6.2, LANE = 9.6, SPARKS = 26
type Unit = { m: TwinMachine; built: Built; root: THREE.Group; ring: THREE.Mesh; beacon: THREE.Mesh; column: THREE.Mesh; top: THREE.Vector3; phase: number; run: number; clock: number; sparks?: { points: THREE.Points; v: Float32Array; life: Float32Array }; smoke?: THREE.Sprite[]; cones?: THREE.Group }

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas'); el.width = w; el.height = h
  draw(el.getContext('2d')!)
  const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}

export class TwinScene {
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(32, 1, 0.5, 260); private controls: OrbitControls
  private composer: EffectComposer; private bloom: UnrealBloomPass; private sun = new THREE.DirectionalLight('#ffffff', 2); private hemi = new THREE.HemisphereLight('#9cc4ff', '#0b1118', 0.5); private plant = new THREE.Group()
  private units: Unit[] = []; private flows: { mesh: THREE.InstancedMesh; line: number; n: number; from: number; to: number; z: number; shift: number }[] = []; private carts: { g: THREE.Group; path: THREE.CurvePath<THREE.Vector3>; u: number; speed: number }[] = []
  private windows = new THREE.MeshBasicMaterial({ color: '#223' }); private strips = new THREE.MeshStandardMaterial({ color: '#05080c', emissive: '#3f97ff', emissiveIntensity: 2 }); private frame = 0; private last = 0; private size = { w: 1, h: 1 }; private data: TwinData | null = null
  private fly: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; k: number } | null = null; private home = { p: new THREE.Vector3(), t: new THREE.Vector3() }; private touched = 0; private slow = 0; private frames = 0; private halo: THREE.Mesh; private selected: string | null = null
  private smokeTex = canvasTexture(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(210,215,220,.55)'); g.addColorStop(1, 'rgba(210,215,220,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64) })
  /** Free share of the picture on the right, kept clear for the panel. */
  clearRight = 0

  constructor(private el: HTMLCanvasElement, private opts: { single?: boolean; motion: boolean; onPick?: (id: string) => void; onHover?: (id: string | null) => void; onLabels?: (at: { id: string; x: number; y: number; far: number }[]) => void }) {
    this.renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, powerPreference: 'high-performance', alpha: false })
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.92
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose()
    this.scene.background = new THREE.Color(BACK); this.scene.fog = new THREE.Fog(BACK, 70, 150); this.scene.add(this.plant, this.hemi, this.sun, this.sun.target)
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04
    this.controls = new OrbitControls(this.camera, el); this.controls.enableDamping = true; this.controls.dampingFactor = 0.07; this.controls.enableZoom = false; this.controls.enablePan = false; this.controls.minPolarAngle = 0.35; this.controls.maxPolarAngle = 1.36
    el.style.touchAction = 'pan-y'
    this.controls.addEventListener('start', () => { this.away = true; this.touched = performance.now(); this.fly = null }); this.controls.addEventListener('end', () => { this.touched = performance.now() })
    const target = new THREE.WebGLRenderTarget(2, 2, { samples: 4, type: THREE.HalfFloatType }); this.composer = new EffectComposer(this.renderer, target)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.34, 0.55, 1.15); this.composer.addPass(new RenderPass(this.scene, this.camera)); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass())
    this.halo = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.75, 3.4, 48, 1, true), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, map: canvasTexture(4, 128, (c) => { const g = c.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#000'); g.addColorStop(1, '#5aa7ff'); c.fillStyle = g; c.fillRect(0, 0, 4, 128) }), opacity: 0.55 })); this.halo.visible = false; this.scene.add(this.halo)
    let down = { x: 0, y: 0 }
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY } })
    el.addEventListener('pointerup', (e) => { if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) { const id = this.hit(e); if (id) opts.onPick?.(id) } })
    el.addEventListener('pointermove', (e) => { if (e.buttons || opts.single) return; const id = this.hit(e); el.style.cursor = id ? 'pointer' : 'grab'; opts.onHover?.(id) })
    el.addEventListener('pointerleave', () => opts.onHover?.(null))
  }

  private hit(e: PointerEvent) {
    const r = this.el.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera)
    let best: { id: string; d: number } | null = null
    const b = new THREE.Box3(), p = new THREE.Vector3()
    for (const u of this.units) { b.setFromCenterAndSize(p.set(u.root.position.x, u.built.height / 2, u.root.position.z), new THREE.Vector3(4.4, u.built.height, 3.3)); if (ray.ray.intersectBox(b, p)) { const d = p.distanceTo(this.camera.position); if (!best || d < best.d) best = { id: u.m.id, d } } }
    return best?.id ?? null
  }

  setData(d: TwinData) {
    const rebuild = this.data?.key !== d.key
    this.data = d
    if (rebuild) this.build(d)
    d.lines.flatMap((l) => l.machines).forEach((m, i) => {
      const u = this.units[i]!; u.m = m
      const heat = d.mode === 'energy' ? '#38a0ff' : '#ff7a2a', color = d.mode === 'health' ? COLOR[m.state] : heat
      ;(u.ring.material as THREE.MeshBasicMaterial).color.set(color); u.ring.visible = d.mode !== 'health' || m.state !== 'healthy'
      const b = u.beacon.material as THREE.MeshStandardMaterial; b.emissive.set(m.status === 'Stopped' ? COLOR.critical : m.status === 'Idle' ? '#3a4a58' : COLOR[m.state])
      ;(u.column.material as THREE.MeshBasicMaterial).color.set(heat); u.column.visible = d.mode !== 'health'; u.column.userData.goal = 0.2 + m.level * 6.5
      if (m.state === 'critical' && !u.smoke) { u.smoke = Array.from({ length: 7 }, (_, k) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false })); s.userData.k = k / 7; u.root.add(s); return s }) }
      u.smoke?.forEach((s) => { s.visible = m.state === 'critical' && d.mode === 'health' })
      if (m.state === 'maintenance' && !u.cones) { u.cones = new THREE.Group(); for (const [x, z] of [[-2.5, 1.9], [0, 2.2], [2.5, 1.9]] as const) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.8, 16), MAT.orange); c.position.set(x, 0.42, z); c.castShadow = true; u.cones.add(c) } u.root.add(u.cones) }
      if (u.cones) u.cones.visible = m.state === 'maintenance'
    })
    this.light()
  }

  /** Daylight follows the plant clock; the hall lamps go down when the plant is closed. */
  private light() {
    const { hour, open } = this.data!, day = Math.max(0, Math.sin(((hour - 6.5) / 11) * Math.PI)), dusk = Math.max(0, 1 - Math.abs(hour - 17) / 2.2) + Math.max(0, 1 - Math.abs(hour - 7) / 1.8), lamps = this.opts.single ? 1 : open ? 1 : 0.28
    const sky = new THREE.Color('#0a1a33').lerp(new THREE.Color('#9fd0ff'), day).lerp(new THREE.Color('#ff9a5a'), Math.min(0.75, dusk))
    this.windows.color.copy(sky).multiplyScalar(0.25 + day * 0.75 + dusk * 0.3); this.sun.color.set('#dce9ff').lerp(new THREE.Color('#fff3df'), day).lerp(new THREE.Color('#ffb27a'), Math.min(0.7, dusk))
    this.sun.intensity = lamps * 1.3 + day * 1.3; this.hemi.intensity = lamps * 0.3 + day * 0.3; this.scene.environmentIntensity = 0.12 + lamps * 0.2 + day * 0.12; this.strips.emissiveIntensity = lamps * 2.4
  }

  private build(d: TwinData) {
    this.plant.clear(); this.units = []; this.flows = []; this.carts = []
    const cols = Math.max(...d.lines.map((l) => l.machines.length)), W = cols * PITCH + 17, D = d.lines.length * LANE + 7, x0 = -W / 2 + 10.5, zOf = (i: number) => -D / 2 + 6 + i * LANE
    if (!this.opts.single) {
      const S = 26, tex = canvasTexture(Math.round(W * S), Math.round(D * S), (c) => {
        c.fillStyle = '#121d29'; c.fillRect(0, 0, W * S, D * S); c.strokeStyle = 'rgba(120,160,200,.10)'; c.lineWidth = 2
        for (let x = 0; x < W; x += 3) { c.beginPath(); c.moveTo(x * S, 0); c.lineTo(x * S, D * S); c.stroke() } for (let z = 0; z < D; z += 3) { c.beginPath(); c.moveTo(0, z * S); c.lineTo(W * S, z * S); c.stroke() }
        d.lines.forEach((l, i) => {
          const z = (zOf(i) + D / 2) * S, h = 5.9 * S; c.fillStyle = '#182a3d'; c.fillRect(1.2 * S, z - 2.2 * S, (W - 2.4) * S, h); c.strokeStyle = '#f0b429'; c.lineWidth = 4; c.setLineDash([26, 16]); c.strokeRect(1.2 * S, z - 2.2 * S, (W - 2.4) * S, h); c.setLineDash([])
          c.fillStyle = '#f3f8fc'; c.font = `800 ${2.05 * S}px Archivo, "Segoe UI", sans-serif`; c.fillText(l.title, 1.9 * S, z + 0.2 * S); c.fillStyle = '#7dbbff'; c.font = `600 ${1.25 * S}px Archivo, "Segoe UI", sans-serif`; c.fillText(l.sub, 1.95 * S, z + 1.95 * S)
        })
      })
      const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.5, D), [MAT.dark, MAT.dark, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.35 }), MAT.dark, MAT.dark, MAT.dark]); floor.position.y = -0.25; floor.receiveShadow = true; this.plant.add(floor)
      const wall = new THREE.MeshStandardMaterial({ color: '#1b2a38', roughness: 0.8, metalness: 0.2 }), H = 9
      const north = box(this.plant, W, H, 0.4, wall, 0, 0, -D / 2 - 0.2), west = box(this.plant, 0.4, H, D, wall, -W / 2 - 0.2, 0, 0); north.castShadow = west.castShadow = false
      for (let i = 0; i < Math.floor(W / 6.5); i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.9), this.windows); p.position.set(-W / 2 + 4 + i * 6.5, 7.2, -D / 2 + 0.03); this.plant.add(p) }
      for (let i = 0; i < Math.floor(D / 6.5); i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.9), this.windows); p.rotation.y = Math.PI / 2; p.position.set(-W / 2 + 0.03, 7.2, -D / 2 + 4 + i * 6.5); this.plant.add(p) }
      for (let i = 0; i <= Math.floor(W / 13); i++) box(this.plant, 0.5, H + 0.3, 0.5, MAT.shade, -W / 2 + 0.6 + i * 13, 0, -D / 2 + 0.3)
      const strip = (w: number, dd: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, dd), this.strips); m.position.set(x, y, z); this.plant.add(m) }
      strip(W, 0.14, 0, 5.8, -D / 2 + 0.12); strip(0.14, D, -W / 2 + 0.12, 5.8, 0); strip(W, 0.06, 0, -0.06, D / 2 + 0.04); strip(0.06, D, W / 2 + 0.04, -0.06, 0)
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(17, 2.4), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, map: canvasTexture(1360, 192, (c) => { c.font = '800 128px Archivo, "Segoe UI", sans-serif'; c.fillStyle = '#ffffff'; c.fillText('FACTORY PULSE', 150, 142); c.strokeStyle = '#4da3ff'; c.lineWidth = 16; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(10, 100); c.lineTo(42, 100); c.lineTo(62, 40); c.lineTo(88, 158); c.lineTo(108, 100); c.lineTo(134, 100); c.stroke() }) })); sign.position.set(-W / 2 + 14, 3.7, -D / 2 + 0.08); this.plant.add(sign)
    } else { const disc = cyl(this.plant, 4.2, 0.3, MAT.dark, 0, -0.32); disc.receiveShadow = true; const rim = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.05, 10, 90), this.strips); rim.rotation.x = Math.PI / 2; rim.position.y = -0.02; this.plant.add(rim) }

    d.lines.forEach((l, li) => {
      const z = this.opts.single ? 0 : zOf(li)
      l.machines.forEach((m, i) => {
        const built = buildMachine(m.kind), root = new THREE.Group(); root.position.set(this.opts.single ? 0 : x0 + i * PITCH, 0, z); root.add(built.group); this.plant.add(root)
        const ring = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.85, 56), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; root.add(ring)
        const pole = built.height * 0.8 + 0.5; cyl(root, 0.06, pole, MAT.shade, 1.95, 0.1, -1.42); const beacon = cyl(root, 0.17, 0.42, new THREE.MeshStandardMaterial({ color: '#000', emissiveIntensity: 3 }), 1.95, pole + 0.1, -1.42); beacon.castShadow = false
        const column = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1, 1.5), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })); column.position.y = built.height; column.scale.y = 0.01; column.userData.goal = 0; root.add(column)
        const u: Unit = { m, built, root, ring, beacon, column, top: new THREE.Vector3(root.position.x, built.height + 1.3, z), phase: i * 1.7 + li * 2.3, run: 0, clock: i * 3.1 }
        if (built.spark) { const pos = new Float32Array(SPARKS * 3).fill(-9000), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const points = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color('#ffcf70').multiplyScalar(2.4), size: 0.1, fog: false })); points.frustumCulled = false; this.plant.add(points); u.sparks = { points, v: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS) } }
        this.units.push(u)
      })
      if (this.opts.single) return
      const from = x0 - 3.4, to = x0 + (l.makers - 1) * PITCH + 3.6, bz = z + 2.75
      box(this.plant, to - from, 0.16, 1, MAT.belt, (from + to) / 2, 0.55, bz); for (const s of [-0.55, 0.55]) box(this.plant, to - from, 0.12, 0.08, MAT.shade, (from + to) / 2, 0.68, bz + s); for (let x = from + 0.6; x < to; x += 3.1) box(this.plant, 0.14, 0.55, 0.9, MAT.shade, x, 0, bz)
      const n = Math.floor((to - from) / 2.05), parts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.46, 0.62), MAT.orange, n); parts.castShadow = true; parts.frustumCulled = false; this.plant.add(parts); this.flows.push({ mesh: parts, line: li, n, from: from + 0.4, to: to - 0.4, z: bz, shift: 0 })
      const px = x0 + l.machines.length * PITCH - 0.8; for (let k = 0; k < 9; k++) box(this.plant, 0.95, 0.8, 0.95, MAT.wood, px + (k % 2), Math.floor(k / 4) * 0.82 + 0.16, z - 1 + (Math.floor(k / 2) % 2)); box(this.plant, 2.2, 0.14, 2.2, MAT.wood, px + 0.5, 0, z - 0.5)
    })
    if (!this.opts.single) {
      const lanes = d.lines.length, corner = (a: [number, number][]) => { const p = new THREE.CurvePath<THREE.Vector3>(), v = a.map(([x, z]) => new THREE.Vector3(x, 0, z)); v.forEach((q, i) => p.add(new THREE.LineCurve3(q, v[(i + 1) % v.length]!))); return p }
      for (let i = 0; i < Math.max(1, lanes - 1); i++) { const za = zOf(i) + 4.6, zb = Math.min(D / 2 - 1.1, zOf(i + 1) + 4.6), g = this.cart(); this.carts.push({ g, path: corner([[-W / 2 + 0.8, za], [W / 2 - 1.2, za], [W / 2 - 1.2, zb], [-W / 2 + 0.8, zb]]), u: i * 0.37, speed: 2.6 + i * 0.4 }) }
    }
    const r = Math.max(W, D) * 0.62; this.sun.position.set(r * 0.35, r * 0.95, r * 0.6); const s = this.sun.shadow.camera; s.left = s.bottom = -r; s.right = s.top = r; s.near = 1; s.far = r * 3; s.updateProjectionMatrix()
    this.scene.traverse((o) => { o.updateMatrixWorld() })
    this.frameHome(W, D)
  }
  private cart() { const g = new THREE.Group(); box(g, 1.7, 0.42, 1.1, MAT.blue, 0, 0.14); box(g, 0.06, 0.12, 0.8, MAT.lamp, 0.87, 0.3); box(g, 0.9, 0.75, 0.9, MAT.wood, -0.15, 0.56); this.plant.add(g); return g }

  private frameHome(W: number, D: number) {
    if (this.opts.single) { this.home.t.set(0, 1.55, 0); this.home.p.set(6.6, 5, 9.5) }
    else { const a = this.size.w / this.size.h, tall = Math.max(1, 1.75 / a), k = Math.max(W, D * 1.5) * 1.0 * tall; this.home.t.set(W * this.clearRight * 0.55, 0.5, D * 0.08); this.home.p.set(this.home.t.x + k * 0.52, k * 0.62, this.home.t.z + k * 0.86); this.scene.fog = new THREE.Fog(BACK, k * 1.3, k * 2.6) }
    this.dims = { W, D }; if (!this.fly && !this.away) { this.camera.position.copy(this.home.p); this.controls.target.copy(this.home.t) }
  }
  private dims = { W: 60, D: 40 }
  /** True once the camera has left the whole-plant view, so a resize or a quality step leaves it where it is. */
  private away = false

  resize(w: number, h: number) {
    if (!w || !h) return
    this.size = { w, h }; const dpr = Math.min(devicePixelRatio, this.slow > 1 ? 1 : 1.75)
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(dpr); this.composer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
    if (this.data) this.frameHome(this.dims.W, this.dims.D)
  }

  select(id: string | null) { this.selected = id; const u = this.units.find((x) => x.m.id === id); this.halo.visible = !!u && !this.opts.single; if (u) this.halo.position.set(u.root.position.x, 1.75, u.root.position.z) }
  /** Flies to a machine, a line (by index), or back to the whole plant. */
  goTo(where: { machine: string } | { line: number } | 'home') {
    let t = this.home.t, p = this.home.p; this.away = where !== 'home'
    if (where !== 'home') {
      const u = 'machine' in where ? this.units.find((x) => x.m.id === where.machine) : null, z = u ? u.root.position.z : (this.units.find((x) => x.m.id === this.data?.lines[(where as { line: number }).line]?.machines[0]?.id)?.root.position.z ?? 0), near = u ? 1 : 2.5, off = u ? this.clearRight * 7 : this.clearRight * 18
      t = new THREE.Vector3((u ? u.root.position.x : 0) + off, 1.4, z); p = new THREE.Vector3(t.x + 7.5 * near, 8.5 * near, z + 15.5 * near)
    }
    this.fly = { p0: this.camera.position.clone(), p1: p.clone(), t0: this.controls.target.clone(), t1: t.clone(), k: this.opts.motion ? 0 : 1 }; this.touched = performance.now()
  }
  zoom(f: number) { this.fly = null; this.away = true; this.touched = performance.now(); const v = this.camera.position.clone().sub(this.controls.target), len = THREE.MathUtils.clamp(v.length() * f, 9, this.home.p.distanceTo(this.home.t) * 1.35); this.camera.position.copy(this.controls.target).add(v.setLength(len)) }

  start() { if (this.frame) return; this.last = performance.now(); const loop = (n: number) => { this.frame = requestAnimationFrame(loop); this.draw(n) }; this.frame = requestAnimationFrame(loop) }
  stop() { cancelAnimationFrame(this.frame); this.frame = 0 }

  private tmp = new THREE.Vector3(); private mat = new THREE.Matrix4()
  private draw(now: number) {
    const real = (now - this.last) / 1000, dt = Math.min(0.05, real); this.last = now
    if (!this.data) return
    if (++this.frames > 20 && this.slow < 3) { this.fps = this.fps * 0.95 + real * 0.05; if (this.fps > 0.036 && this.frames % 60 === 0) { this.slow++; if (this.slow === 1) this.bloom.enabled = false; else if (this.slow === 2) this.resize(this.size.w, this.size.h); else { this.renderer.shadowMap.autoUpdate = false } } } // steps quality down on weak graphics
    const t = now / 1000, move = this.opts.motion ? dt : 0
    for (const u of this.units) {
      const going = u.m.status === 'Running' ? 1 : 0; u.run += (going - u.run) * Math.min(1, dt * 2); u.clock += move * u.run; u.built.move(u.clock, dt * u.run)
      const beat = 0.5 + 0.5 * Math.sin(t * (u.m.state === 'critical' ? 5 : 2.2) + u.phase), ring = u.ring.material as THREE.MeshBasicMaterial; ring.opacity = this.data.mode === 'health' ? (u.m.state === 'critical' ? 0.35 + beat * 0.65 : 0.8) : 0.25 + u.m.level * 0.7; if (u.m.state === 'critical') u.ring.scale.setScalar(1 + beat * 0.07); else u.ring.scale.setScalar(1)
      ;(u.beacon.material as THREE.MeshStandardMaterial).emissiveIntensity = u.m.state === 'critical' || u.m.status === 'Stopped' ? 1 + beat * 5 : u.m.status === 'Idle' ? 0.4 : 2.2
      const c = u.column; if (c.visible) { c.scale.y += ((c.userData.goal as number) - c.scale.y) * Math.min(1, dt * 3); c.position.y = u.built.height + 0.2 + c.scale.y / 2 }
      u.smoke?.forEach((s) => { if (!s.visible) return; const k = (t * 0.22 + (s.userData.k as number)) % 1; s.position.set(Math.sin(k * 5 + u.phase) * 0.5, u.built.height + k * 3.6, 0); s.scale.setScalar(0.8 + k * 2.6); s.material.opacity = (1 - k) * 0.7 })
      if (u.sparks) this.sparks(u, move, going * u.run)
    }
    for (const f of this.flows) { if (this.data.lines[f.line]!.flowing) f.shift += move * 1.15; const len = f.to - f.from; for (let i = 0; i < f.n; i++) { const x = f.from + (((i / f.n) * len + f.shift) % len); this.mat.makeTranslation(x, 0.94, f.z); f.mesh.setMatrixAt(i, this.mat) } f.mesh.instanceMatrix.needsUpdate = true }
    for (const c of this.carts) { if (this.data.open) c.u = (c.u + (move * c.speed) / c.path.getLength()) % 1; const p = c.path.getPointAt(c.u), q = c.path.getPointAt((c.u + 0.004) % 1); c.g.position.copy(p); const a = Math.atan2(-(q.z - p.z), q.x - p.x); let d = a - c.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); c.g.rotation.y += d * Math.min(1, dt * 7) }
    if (this.halo.visible) (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.2 + Math.sin(t * 2.4) * 0.06
    if (this.fly) { const f = this.fly; f.k = Math.min(1, f.k + dt / 1.5); const e = f.k < 0.5 ? 4 * f.k ** 3 : 1 - (-2 * f.k + 2) ** 3 / 2; this.camera.position.lerpVectors(f.p0, f.p1, e); this.camera.position.y += Math.sin(e * Math.PI) * 2.5; this.controls.target.lerpVectors(f.t0, f.t1, e); if (f.k >= 1) this.fly = null }
    else if (this.opts.motion && now - this.touched > 5000) { this.controls.autoRotate = true; this.controls.autoRotateSpeed = this.opts.single ? 1.1 : Math.cos(t * 0.12) * 0.32 } else this.controls.autoRotate = false
    this.controls.update(dt); this.composer.render(dt)
    if (this.opts.onLabels) this.opts.onLabels(this.units.map((u) => { this.tmp.copy(u.top); if (u.column.visible) this.tmp.y += u.column.scale.y; const far = this.tmp.distanceTo(this.camera.position); this.tmp.project(this.camera); return { id: u.m.id, x: (this.tmp.x * 0.5 + 0.5) * this.size.w, y: (0.5 - this.tmp.y * 0.5) * this.size.h, far } }))
  }
  private fps = 0.016
  private sparks(u: Unit, dt: number, on: number) {
    const s = u.sparks!, a = s.points.geometry.getAttribute('position') as THREE.BufferAttribute; u.built.spark!.getWorldPosition(this.tmp); const burst = on > 0.5 && Math.sin(u.clock * 1.7) > -0.2
    for (let i = 0; i < SPARKS; i++) {
      if (s.life[i]! <= 0) { if (burst && Math.random() < dt * 9) { s.life[i] = 0.3 + Math.random() * 0.45; a.setXYZ(i, this.tmp.x, this.tmp.y, this.tmp.z); const q = Math.random() * 6.28, v = 1 + Math.random() * 2.6; s.v[i * 3] = Math.cos(q) * v; s.v[i * 3 + 1] = 1.5 + Math.random() * 3; s.v[i * 3 + 2] = Math.sin(q) * v } else a.setXYZ(i, 0, -9000, 0); continue }
      s.life[i]! -= dt; s.v[i * 3 + 1]! -= 11 * dt; a.setXYZ(i, a.getX(i) + s.v[i * 3]! * dt, Math.max(0.05, a.getY(i) + s.v[i * 3 + 1]! * dt), a.getZ(i) + s.v[i * 3 + 2]! * dt)
    }
    a.needsUpdate = true
  }
  get picked() { return this.selected }
  dispose() { this.stop(); this.controls.dispose(); this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.Material[]).length && (m.material as THREE.MeshStandardMaterial).map) (m.material as THREE.MeshStandardMaterial).map!.dispose() }); this.composer.dispose(); this.renderer.dispose() }
}
