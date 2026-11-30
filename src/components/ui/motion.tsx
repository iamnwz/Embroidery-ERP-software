// Small motion helpers (Framer Motion). Kept light: nothing here runs on table rows,
// so the big data sheets stay instant. Everything respects "reduce motion" in the OS.

import { useEffect, useRef, type ReactNode } from 'react';
import { animate, motion, useReducedMotion, type Transition } from 'framer-motion';

/** Quick, soft easing used everywhere */
export const EASE = [0.22, 1, 0.36, 1] as const;
export const quick: Transition = { duration: 0.18, ease: EASE };
export const spring: Transition = { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 };

/**
 * Counts a number up to its value (in the style of React Bits "CountUp").
 * When the value changes (e.g. another month) it rolls from the old number to the new one.
 * Writes straight into the DOM, so React does not re-render on every frame.
 */
export function CountUp({ value, format, duration = 0.7 }: { value: number; format: (n: number) => string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const reduce = useReducedMotion();
  const fmt = useRef(format);
  fmt.current = format;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || from.current === value) {
      el.textContent = fmt.current(value);
      from.current = value;
      return;
    }
    const controls = animate(from.current, value, {
      duration,
      ease: EASE,
      onUpdate: (v) => (el.textContent = fmt.current(Math.round(v))),
      onComplete: () => (el.textContent = fmt.current(value)),
    });
    from.current = value;
    return () => controls.stop();
  }, [value, duration, reduce]);

  return (
    <span ref={ref} className="num-roll">
      {format(reduce ? value : from.current)}
    </span>
  );
}

/** Fades a page in when the route changes (6px rise, under 200 ms). */
export function PageFade({ id, children }: { id: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div key={id} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={quick}>
      {children}
    </motion.div>
  );
}

/** Children appear one after another (used for KPI rows). */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : 'hidden'}
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.04 } } }}
    >
      {children}
    </motion.div>
  );
}
export const staggerItem = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: quick },
};
