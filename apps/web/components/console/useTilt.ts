'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** True when the user asked the OS for reduced motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

/**
 * Pointer-driven 3D tilt. Writes CSS variables on the element (no React re-render per move):
 *   --rx / --ry  rotation in degrees,  --px / --py  pointer position 0..100% (for glare),
 *   --tx / --ty  -1..1 normalised offset (for parallax layers).
 */
export function useTilt<T extends HTMLElement>(maxDeg = 8) {
  const ref = useRef<T>(null);
  const frame = useRef(0);
  const reduced = useReducedMotion();

  const set = useCallback((x: number, y: number, active: boolean) => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty('--rx', `${(-y * maxDeg).toFixed(2)}deg`);
      el.style.setProperty('--ry', `${(x * maxDeg).toFixed(2)}deg`);
      el.style.setProperty('--px', `${((x + 1) * 50).toFixed(1)}%`);
      el.style.setProperty('--py', `${((y + 1) * 50).toFixed(1)}%`);
      el.style.setProperty('--tx', x.toFixed(3));
      el.style.setProperty('--ty', y.toFixed(3));
      el.dataset.tilt = active ? 'on' : 'off';
    });
  }, [maxDeg]);

  const onPointerMove = useCallback(
    (event: React.PointerEvent<T>) => {
      if (reduced || event.pointerType === 'touch') return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)), true);
    },
    [reduced, set],
  );
  const onPointerLeave = useCallback(() => set(0, 0, false), [set]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return { ref, onPointerMove, onPointerLeave, reduced };
}
