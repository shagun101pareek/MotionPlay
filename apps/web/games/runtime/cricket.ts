import { CricketMatch } from '../cricket/CricketMatch';
import { CricketView } from '../cricket/CricketView';
import { Controls } from '../engine/controls';
import type { RuntimeFactory } from '../engine/runtime';

export const createCricket: RuntimeFactory = (parent, difficulty, mode) => {
  const match = new CricketMatch(difficulty, mode, new Controls(mode));
  const view = new CricketView(parent, mode);
  return {
    update: (dt) => match.update(dt),
    render: (dt, time) => view.render(match.frame, dt, time),
    resize: (width, height) => view.resize(width, height),
    dispose: () => {
      match.dispose();
      view.dispose();
    },
  };
};
