import type { ControllerState, GestureSample } from '@motionplay/shared';
import { commandFromState, type RacketCommand } from './racketCommand.js';

/** Crease lateral movement plus swing vocabulary. Depth is unused at the crease. */
export function mapCricket(state: ControllerState, gesture: GestureSample | null): RacketCommand {
  return commandFromState(state, gesture, false);
}
