import * as THREE from 'three';
import { clamp } from '@motionplay/shared';
import { Athlete, CONTACT_T, type SwingKind } from '../../engine/three/athlete';
import { TABLE } from '../TableTennisPhysics';
import type { OpponentAnim } from '../TableTennisAI';

export interface OpponentVisual {
  x: number;
  anim: OpponentAnim;
  swing: number;
  hand: 'forehand' | 'backhand';
  ballX: number;
  ballY: number;
  ballZ: number;
}

/** Where the far player stands when the ball is deep, and how far they step in for short balls. */
const HOME_Z = TABLE.halfLength + 0.62;
const STEP_IN_Z = TABLE.halfLength + 0.3;
/** End of the follow-through on the shared athlete's stroke curve. */
const FINISH_T = 0.9;

/**
 * The far-end player: the same real-proportioned athlete as the other racket sports, with a
 * table-tennis bat. The CPU's swing value starts at contact, so it maps onto the stroke from the
 * contact frame forward — the bat is on the ball when the ball leaves, not on the backswing.
 */
export function createOpponent(): { object: THREE.Group; apply: (visual: OpponentVisual, time: number) => void } {
  const athlete = new Athlete({
    shirt: 0x2a2350,
    shorts: 0x15161c,
    skin: 0xc9926a,
    hair: 0x1a130f,
    ring: 0x9b7bff,
    equipment: 'paddle',
    shoes: 0xf2f2f0,
  });
  const object = new THREE.Group();
  object.add(athlete.object);
  let lastX = 0;
  let z = HOME_Z;
  let lastTime = -1;

  return {
    object,
    apply(visual, time) {
      const dt = lastTime < 0 ? 1 / 60 : clamp(time - lastTime, 0, 0.1);
      lastTime = time;
      const speed = dt > 0 ? Math.min(3, Math.abs(visual.x - lastX) / dt) : 0;
      const lateral = Math.sign(visual.x - lastX);
      lastX = visual.x;
      // Step in toward a short ball on the far half, drift back otherwise.
      const short = visual.ballZ > 0 && visual.ballZ < TABLE.halfLength * 0.55 && (visual.anim.endsWith('prep') || visual.anim === 'forehand' || visual.anim === 'backhand');
      z += ((short ? STEP_IN_Z : HOME_Z) - z) * (1 - Math.exp(-6 * dt));

      let swing: SwingKind | null = null;
      let swingT = 1;
      if (visual.anim === 'forehand-prep' || visual.anim === 'backhand-prep') {
        swing = visual.anim === 'forehand-prep' ? 'forehand' : 'backhand';
        swingT = 0.12;
      } else if (visual.anim === 'forehand' || visual.anim === 'backhand') {
        swing = visual.anim;
        swingT = CONTACT_T + clamp(visual.swing, 0, 1) * (FINISH_T - CONTACT_T);
      } else if (visual.anim === 'recover') {
        swing = visual.hand;
        swingT = FINISH_T;
      }

      athlete.apply(
        {
          x: visual.x,
          z,
          facing: -1,
          speed: visual.anim === 'move' ? Math.max(speed, 1.2) : speed * 0.5,
          lateral,
          swing,
          swingT,
          celebrate: visual.anim === 'win' ? 1 : 0,
          dejected: visual.anim === 'lose' ? 1 : 0,
          crouch: 0.7,
          ball: { x: visual.ballX, y: visual.ballY, z: visual.ballZ },
        },
        dt,
        time,
      );
    },
  };
}
