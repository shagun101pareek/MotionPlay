import type { RuntimeFactory } from '../engine/runtime';
import { tennisSpec } from '../tennis/tennisSpec';
import { createRallyRuntime } from './rallyRuntime';

export const createTennis: RuntimeFactory = (parent, difficulty, mode) => createRallyRuntime(tennisSpec, parent, difficulty, mode);
