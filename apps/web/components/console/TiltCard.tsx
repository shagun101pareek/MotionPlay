'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useTilt } from './useTilt';

/** Library card that tilts toward the pointer with a moving light glare. Link when `href` is set. */
export function TiltCard({ href, className, children, style }: { href?: string; className: string; children: ReactNode; style?: React.CSSProperties }) {
  const link = useTilt<HTMLAnchorElement>(9);
  const box = useTilt<HTMLDivElement>(5);
  const inner = (
    <>
      {children}
      <span className="glare pointer-events-none absolute inset-0 z-10" />
    </>
  );
  return href ? (
    <Link
      ref={link.ref}
      href={href}
      onPointerMove={link.onPointerMove}
      onPointerLeave={link.onPointerLeave}
      className={`tilt-card ${className}`}
      style={style}
    >
      {inner}
    </Link>
  ) : (
    <div ref={box.ref} onPointerMove={box.onPointerMove} onPointerLeave={box.onPointerLeave} className={`tilt-card ${className}`} style={style}>
      {inner}
    </div>
  );
}
