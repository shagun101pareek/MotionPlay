import type { RallySpec } from '../engine/rally';
import { TENNIS, bounceBall, stepTennis } from './TennisPhysics';

/** Singles lawn tennis on a regulation court. First to three games wins. */
export const tennisSpec: RallySpec = {
  id: 'tennis',
  court: {
    length: TENNIS.length,
    halfWidth: TENNIS.halfWidth,
    netZ: TENNIS.netZ,
    netTop: TENNIS.netHeight,
    serviceLine: TENNIS.serviceZ - TENNIS.netZ,
  },
  gravity: 9.8,
  step: (ball, dt) => stepTennis(ball, dt),
  bounce: (ball) => bounceBall(ball),
  contact: { min: 0.22, max: 2.5, ideal: 1.0, smashMin: 1.9 },
  reach: 1.7,
  runSpeed: 7.2,
  depthBand: { min: -1.6, max: 10.4, home: -0.4 },
  serveHeight: 2.55,
  shots: {
    forehand: { depth: 0.8, flight: 1.05, maxSpeed: 40 },
    backhand: { depth: 0.76, flight: 1.1, maxSpeed: 38 },
    smash: { depth: 0.62, flight: 0.6, maxSpeed: 52 },
    flick: { depth: 0.22, flight: 0.95, maxSpeed: 24 },
    clear: { depth: 0.88, flight: 2.0, maxSpeed: 32 },
    serve: { depth: 0.7, flight: 0.8, maxSpeed: 52 },
  },
  scoring: { kind: 'tennis', games: 3 },
  errorScale: 3.6,
  colors: { player: 0x3ec6ff, opponent: 0xffb347, impact: 0xd8f24a },
};
