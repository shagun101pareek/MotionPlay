import { Controls } from '../engine/controls';
import type { RuntimeFactory } from '../engine/runtime';
import { disposeTableAudio } from '../table-tennis/TableTennisAudio';
import { TableTennisMatch } from '../table-tennis/TableTennisMatch';
import { TableTennisView } from '../table-tennis/view/TableTennisView';

export const createTableTennis: RuntimeFactory = (parent, difficulty, mode) => {
  const match = new TableTennisMatch(difficulty, mode, new Controls(mode));
  const view = new TableTennisView(parent);
  return {
    update: (dt) => match.update(dt),
    render: (dt, time) => view.render(match.frame, dt, time),
    resize: (width, height) => view.resize(width, height),
    dispose: () => {
      match.dispose();
      view.dispose();
      disposeTableAudio();
    },
  };
};
