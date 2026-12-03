import type { Difficulty, PlayMode } from '@motionplay/shared';

/** One running game: simulation + renderer, driven by ThreeStage's animation loop. */
export interface GameRuntime {
  update(dt: number): void;
  render(dt: number, time: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export type RuntimeFactory = (parent: HTMLElement, difficulty: Difficulty, mode: PlayMode) => GameRuntime;

/** Simulation tick. Every engine is tuned and tested at exactly this step. */
export const SIM_STEP = 1 / 60;

/**
 * Fixed-timestep driver: the simulation always advances in SIM_STEP slices, however slowly the
 * browser renders. Variable large steps (a laptop dropping to 20 fps) made movement integrators
 * overshoot — players drifted off court and serves stalled. At most `maxSteps` per frame, so a
 * stalled tab never spirals.
 */
export function createFixedStepper(maxSteps = 4): (frameDt: number, step: (dt: number) => void) => void {
  let accumulator = 0;
  return (frameDt, step) => {
    accumulator = Math.min(accumulator + Math.max(0, frameDt), SIM_STEP * maxSteps);
    while (accumulator >= SIM_STEP) {
      step(SIM_STEP);
      accumulator -= SIM_STEP;
    }
  };
}
