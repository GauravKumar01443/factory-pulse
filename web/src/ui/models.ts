/** Machine models for the 3D plant. Each is about 4 × 3 units on the floor, faces +z, and returns its own motion. */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const std = (color: string, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra })
const glow = (color: string, k: number) => std('#000000', 0, 1, { emissive: color, emissiveIntensity: k })
export const MAT = {
  steel: std('#c3ced9', 0.35, 0.36), shade: std('#8798a8', 0.5, 0.42), dark: std('#26333f', 0.55, 0.5), blue: std('#1f6fe0', 0.3, 0.34), orange: std('#ff7a1f', 0.25, 0.36),
  chrome: std('#f2f6fa', 1, 0.14), glass: std('#0c1a28', 0.2, 0.08, { transparent: true, opacity: 0.86 }), wood: std('#c8955a', 0, 0.8), belt: std('#141c24', 0.2, 0.75),
  screen: glow('#4fc3ff', 1.6), lamp: glow('#dcecff', 1.5), hot: glow('#ff6a1a', 2.6), green: glow('#39e08a', 1.6),
}
const V = (g: THREE.Object3D, m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m }
const cache = new Map<string, THREE.BufferGeometry>()
const geo = <T extends THREE.BufferGeometry>(key: string, make: () => T) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key) as T }
/** Box with its base at y. */
export const box = (g: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => V(g, new THREE.Mesh(geo(`b${w},${h},${d}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(0.09, w / 4, h / 4, d / 4))), m), x, y + h / 2, z)
export const cyl = (g: THREE.Object3D, r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, axis: 'x' | 'y' | 'z' = 'y') => { const c = V(g, new THREE.Mesh(geo(`c${r},${h}`, () => new THREE.CylinderGeometry(r, r, h, 28)), m), x, axis === 'y' ? y + h / 2 : y, z); if (axis === 'x') c.rotation.z = Math.PI / 2; if (axis === 'z') c.rotation.x = Math.PI / 2; return c }

export type Motion = (t: number, dt: number) => void
export type Built = { group: THREE.Group; move: Motion; spark?: THREE.Object3D; height: number }

export function buildMachine(kind: string): Built {
  const g = new THREE.Group(), { steel, shade, dark, blue, orange, chrome, glass, screen, lamp, hot, green, wood } = MAT
  let move: Motion = () => undefined, spark: THREE.Object3D | undefined, height = 3
  box(g, 4.2, 0.16, 3.1, dark)
  switch (kind) {
    case 'CNC lathe': {
      box(g, 4, 0.9, 2, dark, 0, 0.16, -0.2); box(g, 1.3, 1.7, 2, steel, -1.35, 1.06, -0.2); box(g, 0.9, 1.1, 1.5, blue, 1.35, 1.06, -0.2); box(g, 1.9, 1.5, 0.12, glass, 0.15, 1.06, 0.82); box(g, 1.9, 0.12, 0.2, screen, 0.15, 2.5, 0.7)
      const chuck = cyl(g, 0.46, 0.4, chrome, -0.5, 1.75, -0.2, 'x'), bar = cyl(g, 0.17, 1.5, chrome, 0.35, 1.75, -0.2, 'x'), jaw = box(chuck, 0.2, 0.42, 0.2, dark, 0.35, -0.05, 0), tool = box(g, 0.3, 0.5, 0.5, orange, 0.3, 1.1, 0.4); jaw.castShadow = false
      move = (t) => { chuck.rotation.x = bar.rotation.x = t * 14; tool.position.x = 0.35 + Math.sin(t * 0.9) * 0.55 }; height = 2.8; break
    }
    case 'Grinding machine': {
      box(g, 3.9, 1, 2.4, steel, 0, 0.16); box(g, 1.2, 2.1, 1.2, dark, 1.1, 1.16, -0.5); const wheel = cyl(g, 0.78, 0.36, blue, 0.1, 2, -0.2, 'z'), hub = cyl(g, 0.2, 0.5, chrome, 0.1, 2, -0.2, 'z'), table = box(g, 2, 0.2, 0.9, chrome, -0.3, 1.16, 0.3); box(g, 0.7, 0.5, 0.08, screen, -1.3, 0.5, 1.22)
      spark = new THREE.Object3D(); spark.position.set(0.1, 1.42, 0.2); g.add(spark); move = (t) => { wheel.rotation.y = hub.rotation.y = t * 22; table.position.x = -0.3 + Math.sin(t * 1.3) * 0.6 }; height = 3.3; break
    }
    case 'Hydraulic press': {
      box(g, 3.6, 0.8, 2.6, dark, 0, 0.16); for (const x of [-1.45, 1.45]) for (const z of [-0.95, 0.95]) box(g, 0.45, 3, 0.45, steel, x, 0.96, z)
      box(g, 3.8, 0.95, 2.6, steel, 0, 3.96); box(g, 2.2, 0.36, 0.06, blue, 0, 4.25, 1.31); box(g, 2, 0.25, 1.5, blue, 0, 0.96); cyl(g, 0.34, 1.3, chrome, 0, 2.8); const ram = box(g, 2.1, 0.7, 1.6, shade, 0, 2.4), part = box(g, 1.1, 0.12, 0.8, orange, 0, 1.21)
      move = (t) => { const c = (t * 0.55) % 1, y = c < 0.18 ? 1 - c / 0.18 : c < 0.28 ? 0 : Math.min(1, (c - 0.28) / 0.4); ram.position.y = 1.7 + y * y * 1.05; part.visible = c > 0.12 }; height = 5; break
    }
    case 'Induction furnace': {
      const m = shade; box(g, 3.8, 2.5, 2.5, m, 0, 0.16); box(g, 2.5, 1.3, 0.1, dark, -0.2, 0.7, 1.24); const fire = box(g, 2.2, 1, 0.1, hot.clone(), -0.2, 0.85, 1.29), mat = fire.material as THREE.MeshStandardMaterial; cyl(g, 0.42, 1.7, steel, 1.1, 2.66, -0.5); cyl(g, 0.5, 0.16, dark, 1.1, 4.3, -0.5); box(g, 0.5, 0.7, 0.08, screen, 1.5, 1, 1.26)
      const l = new THREE.PointLight('#ff7a2a', 9, 7, 2); l.position.set(-0.2, 1.4, 2.2); g.add(l); move = (t) => { const f = 0.82 + Math.sin(t * 9) * 0.07 + Math.sin(t * 23) * 0.06; mat.emissiveIntensity = 2.6 * f; l.intensity = 9 * f }; height = 4.4; break
    }
    case 'Washing station': {
      box(g, 4.1, 0.5, 2.5, dark, 0, 0.16); box(g, 3.9, 1.7, 2.3, steel, 0, 0.66); box(g, 2.7, 0.9, 0.08, std('#1a7fc0', 0.1, 0.05, { emissive: '#1d9be8', emissiveIntensity: 0.7 }), -0.2, 1.05, 1.17); for (const x of [-0.9, 0.7]) { cyl(g, 0.26, 0.9, shade, x, 2.36, -0.2); cyl(g, 0.36, 0.12, dark, x, 3.2, -0.2) }
      const fans = [-0.9, 0.7].map((x) => box(g, 0.6, 0.05, 0.12, chrome, x, 3.34, -0.2)); move = (t) => fans.forEach((f) => { f.rotation.y = t * 9 }); height = 3.4; break
    }
    case 'Welding robot cell': {
      box(g, 1.7, 0.75, 1.3, steel, 1.05, 0.16, 0.2); const base = new THREE.Group(); base.position.set(-0.95, 0.16, -0.1); g.add(base); cyl(base, 0.62, 0.55, dark); const arm1 = new THREE.Group(); arm1.position.y = 0.75; base.add(arm1); cyl(arm1, 0.36, 0.62, dark, 0, 0, 0, 'z'); box(arm1, 0.42, 2, 0.42, orange, 0, 0.1)
      const arm2 = new THREE.Group(); arm2.position.y = 2.1; arm1.add(arm2); cyl(arm2, 0.3, 0.56, dark, 0, 0, 0, 'z'); const fore = box(arm2, 1.85, 0.34, 0.34, orange, 0.95, -0.17); fore.castShadow = true; const wrist = new THREE.Group(); wrist.position.x = 1.9; arm2.add(wrist); cyl(wrist, 0.2, 0.4, dark, 0, 0, 0, 'z'); cyl(wrist, 0.09, 0.85, chrome, 0, -0.95)
      spark = new THREE.Object3D(); spark.position.y = -1; wrist.add(spark); for (const [x, z] of [[-2, 1.45], [2, 1.45], [2, -1.45], [-2, -1.45]] as const) box(g, 0.1, 1.5, 0.1, MAT.orange, x, 0.16, z)
      move = (t) => { base.rotation.y = Math.sin(t * 0.8) * 0.3; arm1.rotation.z = -0.22 + Math.sin(t * 1.1) * 0.1; arm2.rotation.z = -0.02 + Math.sin(t * 1.1 + 1) * 0.12; wrist.rotation.z = -(arm1.rotation.z + arm2.rotation.z) }; height = 4; break
    }
    case 'Assembly station': {
      box(g, 3.9, 0.22, 2.2, steel, 0, 1.15); for (const x of [-1.7, 1.7]) for (const z of [-0.85, 0.85]) box(g, 0.2, 1, 0.2, dark, x, 0.16, z); for (const x of [-1.75, 1.75]) box(g, 0.2, 2.6, 0.2, shade, x, 1.37, -0.9); box(g, 3.9, 0.3, 0.4, blue, 0, 3.85, -0.9); box(g, 3, 0.07, 0.3, lamp, 0, 3.77, -0.6)
      const head = new THREE.Group(); g.add(head); box(head, 0.55, 0.45, 0.6, orange, 0, 3.35, -0.5); const pin = cyl(head, 0.1, 1.2, chrome, 0, 2.2, -0.4); box(g, 0.8, 0.6, 0.8, blue, -0.9, 1.37, 0.1); cyl(g, 0.32, 0.5, chrome, 0.8, 1.37, 0.1); box(g, 0.8, 0.55, 0.06, screen, 1.2, 2.6, -0.85)
      move = (t) => { head.position.x = Math.sin(t * 0.8) * 1.1; pin.position.y = 2.8 - Math.max(0, Math.sin(t * 3.2)) * 0.4 }; height = 4.1; break
    }
    case 'Conveyor drive': {
      box(g, 4.1, 0.3, 1.5, MAT.belt, 0, 0.95); for (const x of [-1.6, 1.6]) box(g, 0.25, 0.8, 1.4, steel, x, 0.16); const motor = new THREE.Group(); g.add(motor); cyl(motor, 0.72, 1.9, blue, -0.1, 1.98, 0, 'x'); for (let i = 0; i < 6; i++) cyl(motor, 0.79, 0.07, dark, -0.85 + i * 0.3, 1.98, 0, 'x'); box(motor, 0.6, 0.45, 0.5, dark, 0, 2.55); const shaft = cyl(g, 0.2, 0.9, chrome, 1.25, 1.98, 0, 'x'), disc = cyl(g, 0.5, 0.18, orange, 1.55, 1.98, 0, 'x'); box(disc, 0.3, 0.2, 0.3, dark, 0.32, -0.1, 0)
      move = (t) => { shaft.rotation.x = disc.rotation.x = t * 12 }; height = 3; break
    }
    case 'Leak test bench': {
      box(g, 3.9, 1.1, 2.3, steel, 0, 0.16); cyl(g, 0.95, 0.14, dark, -0.8, 1.26); const dome = V(g, new THREE.Mesh(geo('dome', () => new THREE.SphereGeometry(0.85, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)), std('#9fdcff', 0.1, 0.05, { transparent: true, opacity: 0.42 })), -0.8, 1.4, 0), core = cyl(g, 0.34, 0.6, chrome, -0.8, 1.4); box(g, 1.1, 1.6, 0.5, dark, 1.2, 1.26, -0.4); box(g, 0.9, 0.7, 0.06, green, 1.2, 1.95, -0.13)
      move = (t) => { core.rotation.y = t; dome.position.y = 1.4 + Math.max(0, Math.sin(t * 0.7)) * 0.9 }; height = 3; break
    }
    case 'Packaging machine': {
      box(g, 1.9, 2.7, 2.3, steel, -1, 0.16); box(g, 1.2, 1.2, 0.08, glass, -1, 1, 1.16); box(g, 0.9, 0.2, 0.08, screen, -1, 2.4, 1.17); const boxes = [0, 1, 2].map((i) => box(g, 0.85, 0.75, 0.85, wood, 1.1, 0.16 + i * 0.77, -0.5)); box(g, 0.85, 0.75, 0.85, wood, 1.1, 0.16, 0.6); const grip = box(g, 1.1, 0.15, 0.9, orange, 1.1, 2.6, -0.5)
      move = (t) => { const c = (t * 0.35) % 1; boxes[2]!.position.y = 0.16 + 1.54 + 0.375 + (1 - Math.min(1, c * 2)) * 1.1; grip.position.y = boxes[2]!.position.y + 0.46 }; height = 3.4; break
    }
    case 'Air compressor': {
      box(g, 4, 0.25, 2.1, dark, 0, 0.16); cyl(g, 0.88, 3.1, blue, 0, 1.4, 0, 'x'); for (const x of [-1.55, 1.55]) { const s = V(g, new THREE.Mesh(geo('cap', () => new THREE.SphereGeometry(0.88, 24, 16)), blue), x, 1.4, 0); s.scale.x = 0.42 } for (const x of [-0.9, 0.9]) cyl(g, 0.91, 0.1, chrome, x, 1.4, 0, 'x'); const head = box(g, 1.2, 0.9, 1, steel, -0.4, 2.25), fly = cyl(g, 0.5, 0.18, dark, -0.4, 2.75, 0.62, 'z'); box(fly, 0.7, 0.2, 0.1, orange, 0, -0.1, 0); cyl(g, 0.25, 0.9, shade, 0.9, 2.2)
      move = (t) => { fly.rotation.y = t * 11; head.position.x = -0.4 + Math.sin(t * 40) * 0.012 }; height = 3.4; break
    }
    case 'Cutting laser': {
      box(g, 4.1, 0.8, 2.7, dark, 0, 0.16); box(g, 3.7, 0.08, 2.3, chrome, 0, 0.96); const gantry = new THREE.Group(); g.add(gantry); for (const z of [-1.25, 1.25]) box(gantry, 0.4, 1.4, 0.25, steel, 0, 0.96, z); box(gantry, 0.5, 0.45, 2.8, blue, 0, 2.3); const head = box(gantry, 0.4, 0.7, 0.4, orange, 0.1, 1.7), beam = cyl(gantry, 0.03, 0.7, glow('#ff4b4b', 6), 0.1, 1.02); beam.castShadow = false; spark = new THREE.Object3D(); gantry.add(spark)
      move = (t) => { gantry.position.x = Math.sin(t * 0.5) * 1.4; const z = Math.sin(t * 1.7) * 0.9; head.position.z = beam.position.z = z; spark!.position.set(0.1, 1.06, z) }; height = 3; break
    }
    case 'Press brake': {
      box(g, 4.1, 1, 1.6, dark, 0, 0.16); for (const x of [-1.8, 1.8]) box(g, 0.4, 2.6, 1.6, steel, x, 1.16); const ram = box(g, 3.2, 1.2, 0.6, blue, 0, 2.4), sheet = box(g, 2.4, 0.06, 1.2, chrome, 0, 1.2, 0.5); box(g, 0.6, 0.8, 0.1, screen, 2.0, 1.9, 0.9)
      move = (t) => { const d = Math.max(0, Math.sin(t * 1.4)); ram.position.y = 2.95 - d * 0.85; sheet.rotation.x = -d * 0.35 }; height = 3.9; break
    }
    case 'Paint booth': {
      box(g, 4.1, 2.8, 2.9, steel, 0, 0.16); box(g, 3.2, 1.9, 0.1, dark, -0.2, 0.6, 1.44); const panels = ['#ff4f8b', '#ffb000', '#00d0a0'].map((c, i) => box(g, 0.75, 1.3, 0.12, std(c, 0.1, 0.3, { emissive: c, emissiveIntensity: 0.25 }), -1.2 + i, 0.9, 1.52)); for (const x of [-0.9, 0.9]) cyl(g, 0.5, 0.8, dark, x, 2.96, -0.3)
      move = (t) => panels.forEach((p, i) => { p.position.x = -1.45 + ((i + t * 0.25) % 3) * 0.95 }); height = 3.8; break
    }
    default: {
      box(g, 3.9, 2.7, 2.6, steel, 0, 0.16); box(g, 2.2, 1.4, 0.08, glass, -0.5, 1, 1.31); box(g, 2, 0.07, 0.1, lamp, -0.5, 2.32, 1.3); box(g, 0.75, 1.15, 0.12, blue, 1.35, 1.1, 1.32); box(g, 0.55, 0.45, 0.05, screen, 1.35, 1.6, 1.4); box(g, 1.7, 0.45, 1.2, dark, -0.4, 2.86, -0.2)
      const inside = new THREE.PointLight('#7cc8ff', 2.4, 4, 2); inside.position.set(-0.5, 1.8, 1.9); g.add(inside); const spindle = cyl(g, 0.16, 0.8, chrome, -0.5, 1.5, 1.38), door = box(g, 0.1, 1.4, 0.1, chrome, 0.45, 1, 1.38)
      move = (t) => { spindle.position.x = -0.5 + Math.sin(t * 1.3) * 0.7; spindle.position.y = 1.75 + Math.sin(t * 2.7) * 0.15; spindle.rotation.y = t * 20; door.position.x = 0.62 }; height = 3.4
    }
  }
  return { group: g, move, spark, height }
}
