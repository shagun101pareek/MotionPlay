import type { RallySpec } from '../engine/rally';
import { COURT, stepShuttle } from './BadmintonPhysics';

/** Singles badminton on a regulation court. Real dimensions, shuttle drag from BadmintonPhysics. */
export const badmintonSpec: RallySpec = {
  id: 'badminton',
  court: {
    length: COURT.length,
    halfWidth: COURT.halfWidth,
    netZ: COURT.netZ,
    netTop: COURT.netHeight,
    serviceLine: COURT.netZ,
    shortServiceLine: 1.98,
  },
  gravity: 9.8,
  step: (ball, dt) => stepShuttle(ball, dt),
  contact: { min: 0.22, max: 2.7, ideal: 1.45, smashMin: 1.95 },
  reach: 1.55,
  runSpeed: 5.8,
  depthBand: { min: 0.7, max: 5.7, home: 2.8 },
  serveHeight: 1.05,
  shots: {
    forehand: { depth: 0.74, flight: 0.95, maxSpeed: 32 },
    backhand: { depth: 0.7, flight: 1.0, maxSpeed: 30 },
    smash: { depth: 0.55, flight: 0.55, maxSpeed: 48 },
    flick: { depth: 0.16, flight: 1.0, maxSpeed: 20 },
    clear: { depth: 0.9, flight: 1.7, maxSpeed: 34 },
    serve: { depth: 0.6, flight: 1.2, maxSpeed: 26 },
  },
  scoring: { kind: 'rally', points: 11, cap: 15 },
  errorScale: 2.4,
  colors: { player: 0x8d7bff, opponent: 0xff6b8a, impact: 0xffffff },
};
