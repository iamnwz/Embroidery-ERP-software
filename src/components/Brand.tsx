// Brand pieces for the login and loading screens: the wordmark, an embroidery-hoop mark,
// a running-stitch loader and the hoop artwork. Plain SVG, no images to download.

import { useId } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/** A dashed (running-stitch) line that appears as if it is being sewn: a solid line drawn in
 *  a mask reveals the dashes one after another. */
function Stitch({ d, stroke, width, dash, delay = 0, duration = 1.6, transform, loop }: { d: string; stroke: string; width: number; dash: string; delay?: number; duration?: number; transform?: string; loop?: boolean }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const anim = reduce
    ? {}
    : loop
      ? { initial: { pathLength: 0 }, animate: { pathLength: [0, 1, 1], opacity: [1, 1, 0] }, transition: { duration, times: [0, 0.75, 1], repeat: Infinity, ease: 'easeInOut' as const } }
      : { initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { duration, delay, ease: [0.22, 1, 0.36, 1] as const } };
  return (
    <g transform={transform}>
      <mask id={id} maskUnits="userSpaceOnUse" x="-50" y="-50" width="600" height="600">
        <motion.path d={d} fill="none" stroke="#fff" strokeWidth={width + 4} strokeLinecap="round" {...anim} />
      </mask>
      <path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" mask={`url(#${id})`} />
    </g>
  );
}

export const BRAND = { name: 'M.EJAZ', trade: 'Embroidery Factory', full: 'M.EJAZ EMBROIDERY FACTORY' };

/** Hoop with a running stitch and a needle — the small logo */
export function BrandMark({ size = 44, light = false }: { size?: number; light?: boolean }) {
  const ink = light ? '#f4efe2' : '#fff';
  return (
    <span className={`bmark ${light ? 'light' : ''}`} style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 48 48" width={size * 0.72} height={size * 0.72}>
        <circle cx="24" cy="24" r="16.5" fill="none" stroke={ink} strokeOpacity="0.95" strokeWidth="2.6" />
        <circle cx="24" cy="24" r="11" fill="none" stroke={ink} strokeWidth="2" strokeDasharray="3.2 2.6" strokeLinecap="round" />
        <path d="M35 8.5 L19.5 33" stroke="#d9b45a" strokeWidth="2" strokeLinecap="round" />
        <ellipse cx="34.2" cy="9.8" rx="1.1" ry="2.2" transform="rotate(32 34.2 9.8)" fill="none" stroke="#d9b45a" strokeWidth="1.2" />
      </svg>
    </span>
  );
}

/** "M.EJAZ" + "Embroidery Factory" */
export function Wordmark({ size = 'lg', light = false }: { size?: 'sm' | 'lg' | 'xl'; light?: boolean }) {
  return (
    <div className={`wordmark ${size} ${light ? 'light' : ''}`}>
      <span className="wm-name">{BRAND.name}</span>
      <span className="wm-trade">
        <i aria-hidden />
        {BRAND.trade}
        <i aria-hidden />
      </span>
    </div>
  );
}

/** A thread being sewn across: dashes draw in one after another, then repeat */
export function StitchLoader() {
  return (
    <svg className="stitch-loader" viewBox="0 0 220 24" width="220" height="24" aria-hidden>
      <path d="M4 12 C 40 2, 70 22, 110 12 S 180 2, 216 12" fill="none" stroke="rgba(30,91,58,0.14)" strokeWidth="2" strokeDasharray="7 6" strokeLinecap="round" />
      <Stitch d="M4 12 C 40 2, 70 22, 110 12 S 180 2, 216 12" stroke="#1e6b43" width={2.4} dash="7 6" duration={1.8} loop />
    </svg>
  );
}

/** Large decorative hoop with a stitched flower, for the login panel */
export function HoopArt() {
  const reduce = useReducedMotion();
  return (
    <svg className="hoop-art" viewBox="0 0 400 400" aria-hidden>
      {/* hoop: outer wooden ring + inner ring + screw */}
      <circle cx="200" cy="200" r="168" fill="none" stroke="rgba(244,239,226,0.22)" strokeWidth="14" />
      <circle cx="200" cy="200" r="150" fill="none" stroke="rgba(244,239,226,0.12)" strokeWidth="2" />
      <rect x="190" y="18" width="20" height="26" rx="5" fill="rgba(244,239,226,0.22)" />
      {/* fabric weave */}
      <defs>
        <pattern id="weave" width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M0 4h8M4 0v8" stroke="rgba(244,239,226,0.05)" strokeWidth="1" />
        </pattern>
        <clipPath id="cloth"><circle cx="200" cy="200" r="149" /></clipPath>
      </defs>
      <circle cx="200" cy="200" r="149" fill="url(#weave)" />
      <g clipPath="url(#cloth)">
        {/* stem and leaves (running stitch) */}
        <Stitch d="M200 330 C 196 290, 206 260, 200 222" stroke="#cfe3d3" width={3} dash="9 6" delay={0.2} />
        <Stitch d="M200 290 C 170 286, 150 266, 146 242 C 172 246, 192 262, 200 290" stroke="#cfe3d3" width={2.6} dash="7 5" delay={0.5} />
        <Stitch d="M201 268 C 228 262, 248 240, 252 216 C 226 222, 208 240, 201 268" stroke="#cfe3d3" width={2.6} dash="7 5" delay={0.7} />
        {/* petals (gold zari) */}
        {[0, 60, 120, 180, 240, 300].map((a, i) => (
          <Stitch key={a} d="M200 186 C 186 162, 188 132, 200 116 C 212 132, 214 162, 200 186" transform={`rotate(${a} 200 186)`} stroke="#d9b45a" width={2.6} dash="6 4.5" delay={0.9 + i * 0.12} duration={1.2} />
        ))}
        {/* sequins in the centre */}
        {[0, 72, 144, 216, 288].map((a, i) => (
          <motion.circle
            key={a}
            cx={200 + 11 * Math.cos((a * Math.PI) / 180)}
            cy={186 + 11 * Math.sin((a * Math.PI) / 180)}
            r="4.2"
            fill="#f4efe2"
            initial={reduce ? false : { scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 1.8 + i * 0.08, type: 'spring', stiffness: 400, damping: 18 }}
          />
        ))}
        <circle cx="200" cy="186" r="5" fill="#d9b45a" />
        {/* border stitch */}
        <Stitch d="M200 68 A132 132 0 1 1 199.9 68" stroke="rgba(207,227,211,0.55)" width={2} dash="4 7" delay={0.1} duration={2.2} />
      </g>
    </svg>
  );
}
