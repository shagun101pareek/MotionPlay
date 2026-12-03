import type { Difficulty, PlayMode } from '@motionplay/shared';
import { Controls } from '../engine/controls';
import { RallyMatch, type RallySpec } from '../engine/rally';
import type { GameRuntime } from '../engine/runtime';
import { RallyView } from '../engine/three/rallyView';

export function createRallyRuntime(spec: RallySpec, parent: HTMLElement, difficulty: Difficulty, mode: PlayMode): GameRuntime {
  const match = new RallyMatch(spec, difficulty, mode, new Controls(mode));
  const view = new RallyView(parent, spec, mode, {
    playerShirt: spec.colors.player,
    opponentShirt: spec.colors.opponent,
    ringPlayer: spec.colors.player,
    ringOpponent: spec.colors.opponent,
  });
  return {
    update: (dt) => match.update(dt),
    render: (dt, time) => view.render(match.frame, dt, time),
    resize: (width, height) => view.resize(width, height),
    dispose: () => {
      match.dispose();
      view.dispose();
    },
  };
}
