// Keeps the open app fresh on every device:
//  - pull down at the top of the page (phone) to load everything again from the database
//  - coming back to the app (switching tabs, unlocking the phone, back online) loads it again too
// Live changes from other devices arrive by themselves (see store/cloud.ts); this covers the gaps.

import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, WifiOff } from 'lucide-react';
import { refreshFromCloud, useRefresh } from '../../store/cloud';
import { demoMode } from '../../lib/supabase';

const TRIGGER = 70; // px of pull (after damping) that starts a refresh
const MAX = 110;
const AGAIN_AFTER = 10_000; // coming back within 10 s of the last load does not load again

type Phase = 'idle' | 'loading' | 'done' | 'offline';

const atTop = () => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;
/** places where a downward drag means something else (dialogs, open lists) */
const blocked = (t: EventTarget | null) =>
  !!document.querySelector('.overlay') || (t instanceof Element && !!t.closest('.overlay, .adv-menu, .gsearch-panel, .picker-list, [data-no-pull]'));

export function LiveRefresh() {
  const [pull, setPull] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;

  const run = async () => {
    setPhase('loading');
    setPull(TRIGGER);
    let ok: boolean;
    if (demoMode) {
      await new Promise((r) => setTimeout(r, 600)); // demo: nothing to load
      ok = true;
    } else {
      ok = await refreshFromCloud();
      if (!ok && useRefresh.getState().busy) {
        // another load was already running: wait for it
        await new Promise<void>((r) => {
          const off = useRefresh.subscribe((s) => !s.busy && (off(), r()));
        });
        ok = true;
      }
    }
    setPhase(ok || navigator.onLine ? 'done' : 'offline');
    setTimeout(() => {
      setPhase('idle');
      setPull(0);
    }, ok ? 650 : 1600);
  };

  // coming back to the app
  useEffect(() => {
    if (demoMode) return;
    const back = () => {
      if (document.visibilityState === 'visible' && Date.now() - useRefresh.getState().last > AGAIN_AFTER) void refreshFromCloud();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('online', back);
    window.addEventListener('pageshow', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      window.removeEventListener('online', back);
      window.removeEventListener('pageshow', back);
    };
  }, []);

  // pull down at the top of the page
  useEffect(() => {
    let active = false;
    let decided = false;
    let x0 = 0;
    let y0 = 0;
    let dist = 0;
    const start = (e: TouchEvent) => {
      active = false;
      if (e.touches.length !== 1 || phaseRef.current !== 'idle' || !atTop() || blocked(e.target)) return;
      active = true;
      decided = false;
      dist = 0;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    };
    const move = (e: TouchEvent) => {
      if (!active) return;
      const dx = e.touches[0].clientX - x0;
      const dy = e.touches[0].clientY - y0;
      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        decided = true;
        // sideways (a wide sheet) or upwards is ordinary scrolling
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || !atTop()) {
          active = false;
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      dist = Math.max(0, Math.min(MAX, dy * 0.5));
      setPull(dist);
    };
    const end = () => {
      if (!active) return;
      active = false;
      if (dist >= TRIGGER) void run();
      else setPull(0);
      dist = 0;
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase === 'idle' && pull === 0) return null;
  const ready = pull >= TRIGGER;
  const label = phase === 'loading' ? 'Updating…' : phase === 'done' ? 'Up to date' : phase === 'offline' ? 'No internet — showing saved data' : ready ? 'Release to refresh' : 'Pull to refresh';
  return (
    <div
      className={`ptr ${phase} ${ready ? 'ready' : ''}`}
      role="status"
      aria-live="polite"
      style={{ transform: `translate(-50%, ${Math.round(pull * 0.9)}px)`, opacity: phase === 'idle' ? Math.min(1, pull / (TRIGGER * 0.6)) : 1 }}
    >
      <span className="ptr-ball">
        {phase === 'done' ? <Check size={16} /> : phase === 'offline' ? <WifiOff size={16} /> : <RefreshCw size={16} style={phase === 'idle' ? { transform: `rotate(${Math.round(pull * 3.2)}deg)` } : undefined} />}
      </span>
      <span className="ptr-text">{label}</span>
    </div>
  );
}
