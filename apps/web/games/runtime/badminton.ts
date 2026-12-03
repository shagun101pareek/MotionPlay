import type { RuntimeFactory } from '../engine/runtime';
import { badmintonSpec } from '../badminton/badmintonSpec';
import { createRallyRuntime } from './rallyRuntime';

export const createBadminton: RuntimeFactory = (parent, difficulty, mode) => createRallyRuntime(badmintonSpec, parent, difficulty, mode);
