import type { ControllerState, GestureSample } from '@motionplay/shared';
import { commandFromState, type RacketCommand } from './racketCommand.js';

/**
 * Table-tennis racket stays on the end line for lateral placement.
 * Vertical tilt is kept so the phone can influence shot arc / racket height;
 * it does not move the racket into the table depth.
 */
export function mapTableTennis(state: ControllerState, gesture: GestureSample | null): RacketCommand {
  const command = commandFromState(state, gesture, true);
  return command;
}
