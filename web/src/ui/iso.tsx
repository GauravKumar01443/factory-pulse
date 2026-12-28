/** Machines drawn as small three-dimensional models from boxes, cylinders and faces. Light comes from the upper left. */
import type { ReactNode } from 'react'

export type P3 = [number, number, number]
/** x runs along the line, y towards the viewer, z up. */
export const project = ([x, y, z]: P3): [number, number] => [(x - y) * 0.88, (x + y) * 0.4 - z]
const pts = (v: P3[]) => v.map((p) => project(p).map((n) => n.toFixed(1)).join(',')).join(' ')

type Tone = { top: string; left: string; right: string }
export const STEEL: Tone = { top: '#eef3f7', left: '#b9c6d2', right: '#8e9fae' }
const DARK: Tone = { top: '#5d7083', left: '#41525f', right: '#2f3d49' }
const BLUE: Tone = { top: '#6fb0ff', left: '#3c86e8', right: '#2566bd' }
const GLASS = '#1b2a38'

export const Face = ({ p, fill, o }: { p: P3[]; fill: string; o?: number }) => <polygon points={pts(p)} fill={fill} opacity={o} />
export const Box = ({ at: [x, y, z], s: [w, d, h], t = STEEL }: { at: P3; s: P3; t?: Tone }) => (
  <>
    <Face fill={t.left} p={[[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]]} />
    <Face fill={t.right} p={[[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]]} />
    <Face fill={t.top} p={[[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]]} />
  </>
)
/** A panel on the front (left-lit) or end (right) face. */
const Front = ({ x, y, z, w, h, fill, o }: { x: number; y: number; z: number; w: number; h: number; fill: string; o?: number }) => <Face fill={fill} o={o} p={[[x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h]]} />
const End = ({ x, y, z, d, h, fill }: { x: number; y: number; z: number; d: number; h: number; fill: string }) => <Face fill={fill} p={[[x, y, z], [x, y + d, z], [x, y + d, z + h], [x, y, z + h]]} />
const Cyl = ({ at: [x, y, z], r, h, t = STEEL }: { at: P3; r: number; h: number; t?: Tone }) => {
  const [cx, cy] = project([x, y, z]), rx = r * 1.2, ry = r * 0.55
  return <><path d={`M${cx - rx} ${cy - h}V${cy}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}V${cy - h}Z`} fill={t.left} /><path d={`M${cx + rx * 0.25} ${cy - h}V${cy + ry * 0.97}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}V${cy - h}Z`} fill={t.right} /><ellipse cx={cx} cy={cy - h} rx={rx} ry={ry} fill={t.top} /></>
}
const Rod = ({ a, b, w, c }: { a: P3; b: P3; w: number; c: string }) => { const [x1, y1] = project(a), [x2, y2] = project(b); return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} strokeWidth={w} strokeLinecap="round" /> }
const Dot = ({ p, r, c }: { p: P3; r: number; c: string }) => { const [x, y] = project(p); return <circle cx={x} cy={y} r={r} fill={c} /> }

// Every model stands on a 56 × 40 footprint with its corner at the origin.
const cnc = <><Box at={[2, 2, 0]} s={[50, 36, 36]} /><Front x={8} y={38} z={10} w={26} h={19} fill={GLASS} /><Front x={10} y={38} z={12} w={8} h={15} fill="#6fb0ff" o={0.35} /><Front x={39} y={38} z={14} w={9} h={14} fill="#3c86e8" /><End x={52} y={8} z={6} d={24} h={6} fill="#5d7083" /><Box at={[10, 8, 36]} s={[20, 14, 5]} t={DARK} /></>
const MODELS: Record<string, ReactNode> = {
  'CNC machining centre': cnc,
  'CNC lathe': <><Box at={[0, 6, 0]} s={[56, 30, 12]} t={DARK} /><Box at={[0, 6, 12]} s={[18, 30, 20]} /><Cyl at={[26, 24, 14]} r={6} h={7} /><Rod a={[20, 24, 22]} b={[46, 24, 22]} w={6} c="#dfe7ee" /><Box at={[42, 12, 12]} s={[12, 20, 14]} t={BLUE} /></>,
  'Grinding machine': <><Box at={[2, 4, 0]} s={[52, 34, 14]} /><Front x={6} y={38} z={4} w={18} h={6} fill="#3c86e8" /><Box at={[34, 6, 14]} s={[16, 16, 28]} t={DARK} /><Cyl at={[22, 20, 16]} r={12} h={7} t={BLUE} /><Box at={[8, 28, 14]} s={[28, 6, 4]} t={DARK} /></>,
  'Hydraulic press': <><Box at={[4, 4, 0]} s={[46, 34, 10]} t={DARK} /><Box at={[6, 6, 10]} s={[7, 7, 32]} /><Box at={[42, 6, 10]} s={[7, 7, 32]} /><Box at={[16, 12, 10]} s={[22, 18, 5]} t={BLUE} /><Box at={[18, 14, 24]} s={[18, 14, 18]} t={DARK} /><Box at={[6, 29, 10]} s={[7, 7, 32]} /><Box at={[42, 29, 10]} s={[7, 7, 32]} /><Box at={[4, 4, 42]} s={[47, 34, 12]} /><Front x={14} y={38} z={45} w={26} h={6} fill="#3c86e8" /></>,
  'Induction furnace': <><Box at={[2, 2, 0]} s={[50, 36, 30]} t={{ top: '#8d9cab', left: '#66788a', right: '#4b5b6a' }} /><Front x={9} y={38} z={7} w={30} h={15} fill="#3a1a0c" /><Front x={11} y={38} z={9} w={26} h={11} fill="#ff8a3c" /><Front x={16} y={38} z={11} w={16} h={7} fill="#ffd08a" /><Cyl at={[38, 14, 30]} r={6} h={16} /></>,
  'Washing station': <><Box at={[0, 4, 0]} s={[56, 34, 8]} t={DARK} /><Box at={[2, 5, 8]} s={[52, 32, 22]} /><Front x={8} y={37} z={12} w={34} h={11} fill="#58b7e8" /><Front x={8} y={37} z={18} w={34} h={5} fill="#a9def7" /><End x={54} y={12} z={9} d={18} h={14} fill={GLASS} /><Cyl at={[16, 18, 30]} r={4} h={12} /><Cyl at={[34, 18, 30]} r={4} h={12} /></>,
  'Welding robot cell': <><Box at={[2, 4, 0]} s={[52, 34, 5]} t={DARK} /><Cyl at={[16, 18, 5]} r={9} h={7} /><Rod a={[16, 18, 13]} b={[13, 18, 38]} w={9} c="#ff8a3c" /><Rod a={[13, 18, 38]} b={[38, 22, 46]} w={7} c="#ffa15f" /><Rod a={[38, 22, 46]} b={[42, 24, 24]} w={4.500} c="#dfe7ee" /><Dot p={[13, 18, 38]} r={5.500} c="#41525f" /><Dot p={[38, 22, 46]} r={4.500} c="#41525f" /><Box at={[34, 16, 5]} s={[16, 14, 11]} /><Dot p={[42, 24, 20]} r={3} c="#fff3b0" /></>,
  'Assembly station': <><Box at={[4, 8, 0]} s={[5, 5, 16]} t={DARK} /><Box at={[46, 8, 0]} s={[5, 5, 16]} t={DARK} /><Box at={[4, 30, 0]} s={[5, 5, 16]} t={DARK} /><Box at={[46, 30, 0]} s={[5, 5, 16]} t={DARK} /><Box at={[2, 6, 16]} s={[52, 31, 4]} /><Box at={[4, 8, 20]} s={[4, 4, 28]} t={DARK} /><Box at={[47, 8, 20]} s={[4, 4, 28]} t={DARK} /><Box at={[4, 8, 46]} s={[47, 5, 5]} t={BLUE} /><Box at={[12, 18, 20]} s={[15, 12, 8]} t={BLUE} /><Box at={[33, 20, 20]} s={[11, 9, 5]} t={DARK} /></>,
  'Conveyor drive': <><Box at={[0, 12, 8]} s={[56, 20, 5]} t={DARK} /><Box at={[4, 14, 0]} s={[4, 16, 8]} /><Box at={[46, 14, 0]} s={[4, 16, 8]} /><Box at={[16, 14, 13]} s={[24, 16, 15]} t={BLUE} />{[0, 1, 2, 3].map((i) => <Front key={i} x={19 + i * 5} y={30} z={15} w={2} h={10} fill="#174b91" />)}<Cyl at={[46, 21, 13]} r={5} h={9} /></>,
  'Leak test bench': <><Box at={[2, 6, 0]} s={[52, 32, 14]} /><Front x={8} y={38} z={4} w={14} h={6} fill="#3c86e8" /><Cyl at={[18, 21, 14]} r={10} h={15} t={{ top: '#d5effc', left: '#8fcdee', right: '#5fa9d1' }} /><Box at={[36, 10, 14]} s={[14, 8, 22]} t={DARK} /><Front x={38} y={18} z={22} w={10} h={9} fill="#7be0b0" /></>,
  'Packaging machine': <><Box at={[2, 4, 0]} s={[26, 34, 36]} /><Front x={7} y={38} z={12} w={14} h={15} fill={GLASS} /><Box at={[32, 6, 0]} s={[20, 14, 14]} t={{ top: '#e9c391', left: '#c99a60', right: '#a67a45' }} /><Box at={[32, 6, 14]} s={[20, 14, 13]} t={{ top: '#f0cf9f', left: '#d3a56b', right: '#b0844e' }} /><Box at={[32, 23, 0]} s={[20, 14, 14]} t={{ top: '#f0cf9f', left: '#d3a56b', right: '#b0844e' }} /></>,
  'Air compressor': <><Box at={[2, 8, 0]} s={[52, 26, 5]} t={DARK} /><Rod a={[12, 21, 17]} b={[46, 21, 17]} w={24} c="#3c86e8" /><Rod a={[12, 19, 21]} b={[46, 19, 21]} w={7} c="#79b5ff" /><Box at={[16, 12, 27]} s={[16, 14, 12]} /><Cyl at={[42, 20, 27]} r={5} h={11} t={DARK} /></>,
  'Cutting laser': <><Box at={[0, 2, 0]} s={[56, 38, 9]} t={DARK} /><Box at={[4, 6, 9]} s={[48, 30, 2]} /><Box at={[24, 2, 9]} s={[7, 5, 28]} /><Rod a={[27, 24, 34]} b={[27, 24, 12]} w={2.500} c="#ff5b5b" /><Dot p={[27, 24, 12]} r={3.500} c="#ffd0a0" /><Box at={[24, 2, 34]} s={[7, 36, 7]} t={BLUE} /><Box at={[24, 35, 9]} s={[7, 5, 28]} /></>,
  'Press brake': <><Box at={[0, 8, 0]} s={[56, 24, 12]} t={DARK} /><Box at={[2, 10, 12]} s={[7, 18, 30]} /><Box at={[47, 10, 12]} s={[7, 18, 30]} /><Box at={[2, 12, 24]} s={[52, 12, 24]} t={BLUE} /><Front x={12} y={24} z={26} w={32} h={3} fill="#174b91" /></>,
  'Paint booth': <><Box at={[0, 0, 0]} s={[56, 40, 36]} /><Front x={6} y={40} z={3} w={36} h={25} fill="#23394d" /><Front x={8} y={40} z={5} w={10} h={21} fill="#ee7fac" /><Front x={20} y={40} z={5} w={10} h={21} fill="#f2a600" /><Front x={32} y={40} z={5} w={8} h={21} fill="#00b894" /><Cyl at={[18, 18, 36]} r={7} h={9} t={DARK} /><Cyl at={[38, 18, 36]} r={7} h={9} t={DARK} /></>,
}
export const Model = ({ kind }: { kind: string }) => <>{MODELS[kind] ?? cnc}</>

/** One machine on its own plinth, for headers and tables. */
export const MachinePicture = ({ kind, color, className }: { kind: string; color?: string; className?: string }) => (
  <svg viewBox="-54 -60 122 114" className={className} aria-hidden>
    {color && <><Face p={[[-7, -7, -4], [63, -7, -4], [63, 47, -4], [-7, 47, -4]]} fill={color} o={0.28} /><polygon points={pts([[-7, -7, -4], [63, -7, -4], [63, 47, -4], [-7, 47, -4]])} fill="none" stroke={color} strokeWidth="1.6" /></>}
    <Model kind={kind} />
  </svg>
)
