/** Side-view drawings of each machine type for the factory floor. 64 × 44, drawn in the current text colour. */
import type { ReactNode } from 'react'

const S = { fill: 'var(--panel)', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round', strokeLinecap: 'round' } as const
const D = { fill: 'currentColor', fillOpacity: 0.16, stroke: 'none' } as const
const cnc = <><path {...S} d="M8 40V9h40l8 6v25z" /><rect {...D} x="13" y="15" width="24" height="17" /><rect {...S} x="13" y="15" width="24" height="17" /><path {...S} d="M25 15v7m-3 0h6l-3 5z" /><path {...S} d="M42 18h9M42 23h9M42 28h5" /></>
const SHAPES: Record<string, ReactNode> = {
  'CNC machining centre': cnc,
  'CNC lathe': <><path {...S} d="M4 40V20l5-7h46l5 7v20z" /><rect {...D} x="13" y="20" width="34" height="12" /><rect {...S} x="13" y="20" width="34" height="12" /><circle {...S} cx="18" cy="26" r="4" /><path {...S} d="M22 26h16m0-3 5 3-5 3z" /></>,
  'Grinding machine': <><path {...S} d="M6 40v-9h52v9zM40 31V8h12v23" /><circle {...D} cx="31" cy="17" r="10" /><circle {...S} cx="31" cy="17" r="10" /><circle {...S} cx="31" cy="17" r="2.5" /><path {...S} d="M12 31v-3h30v3" /></>,
  'Hydraulic press': <><path {...S} d="M10 40V5h44v35h-8V17H18v23z" /><rect {...D} x="24" y="17" width="16" height="7" /><path {...S} d="M28 5v12m8-12v12M22 17h20v7H22zM20 40v-6h24v6z" /></>,
  'Induction furnace': <><rect {...S} x="7" y="9" width="50" height="31" rx="2" /><rect {...D} x="15" y="17" width="34" height="15" /><path {...S} d="M15 32V17h34v15zM20 28c3-9 5 3 8-6s5 3 8-6 4 4 8-2" /></>,
  'Washing station': <><path {...S} d="M5 40V12h54v28zM5 28h54" /><path {...S} d="M15 12v4m11-4v4m11-4v4m11-4v4M15 20v3m11-1v3m11-5v3m11-1v3" /><rect {...D} x="5" y="28" width="54" height="12" /></>,
  'Welding robot cell': <><path {...S} d="M8 40h20v-6H8zM18 34 15 18 34 8l12 12" /><circle {...S} cx="15" cy="18" r="3.5" /><circle {...S} cx="34" cy="8" r="3.5" /><path {...S} d="m46 20 3 6M38 40v-8h20v8zM52 24l3-3M54 28h4" /></>,
  'Assembly station': <><path {...S} d="M6 27h52v4H6zM11 31v9m42-9v9" /><path {...S} d="M20 27v-8h12v8M42 5v10m-4-4h8v8h-8zM12 5h40" /><rect {...D} x="20" y="19" width="12" height="8" /></>,
  'Conveyor drive': <><rect {...S} x="4" y="21" width="56" height="12" rx="6" /><circle {...S} cx="11" cy="27" r="3" /><circle {...S} cx="25" cy="27" r="3" /><circle {...S} cx="39" cy="27" r="3" /><circle {...S} cx="53" cy="27" r="3" /><path {...S} d="M14 33v7m36-7v7" /><rect {...D} x="22" y="8" width="20" height="13" /><path {...S} d="M22 21V8h20v13zM27 8v13m5-13v13m5-13v13" /></>,
  'Leak test bench': <><path {...S} d="M7 40v-9h50v9z" /><circle {...D} cx="22" cy="18" r="11" /><circle {...S} cx="22" cy="18" r="11" /><path {...S} d="m22 18 5-6M33 18h9v13m-6 0V22h14v9" /></>,
  'Packaging machine': <><path {...S} d="M12 40V18l20-9 20 9v22z" /><path {...S} d="m12 18 20 8 20-8M32 26v14" /><path {...D} d="m12 18 20 8v14H12z" /></>,
  'Air compressor': <><rect {...D} x="6" y="20" width="52" height="15" rx="7.5" /><rect {...S} x="6" y="20" width="52" height="15" rx="7.5" /><path {...S} d="M15 35v5m34-5v5M16 20V9h16v11M36 20v-7h12v7" /><circle {...S} cx="24" cy="14.500" r="3" /></>,
  'Cutting laser': <><path {...S} d="M5 33h54v7H5zM9 33V8h46v25" /><path {...S} d="M9 14h46M27 10h10v10l-5 4-5-4z" /><path {...S} strokeDasharray="1 3" d="M32 25v8" /><rect {...D} x="27" y="10" width="10" height="10" /></>,
  'Press brake': <><path {...S} d="M6 40V6h52v34h-6V24H12v16z" /><path {...D} d="M12 12h40v12H12z" /><path {...S} d="M17 24h30l-15 7zM14 40h36v-5H36l-4-3-4 3H14z" /></>,
  'Paint booth': <><path {...S} d="M6 40V12h52v28zM20 12V5h24v7" /><rect {...D} x="6" y="12" width="52" height="28" /><path {...S} d="M14 21h9v5h-5v6M27 20l6-3m-6 6h7m-7 3 6 3" /><rect {...S} x="39" y="19" width="12" height="16" /></>,
}
export const Glyph = ({ kind, className }: { kind: string; className?: string }) => <svg viewBox="0 0 64 44" className={className} aria-hidden>{SHAPES[kind] ?? cnc}</svg>
