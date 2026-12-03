import { ClientEvents, ServerEvents, isControllerSlot } from '@motionplay/shared';
import type {
  ControllerConnectedPayload,
  ControllerDisconnectedPayload,
  ControllerSlot,
  GameLifecyclePayload,
  RelayedControllerButton,
  RelayedControllerGesture,
  RelayedControllerInput,
} from '@motionplay/shared';
import { gameCommands, gameFeedback, inputFor } from './gameBridge';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- socket.io's own listener type
type Listener = (...args: any[]) => void;

/** The subset of a socket.io client the relay needs (lets Node tests pass a real client). */
export interface RelaySocket {
  connected: boolean;
  on(event: string, listener: Listener): unknown;
  off(event: string, listener: Listener): unknown;
  volatile: { emit(event: string, payload: unknown): unknown };
}

/** Every relayed message is stamped by the server with the seat that sent it. */
function slotOf(payload: { slot?: unknown }): ControllerSlot {
  return isControllerSlot(payload.slot) ? payload.slot : 1;
}

/**
 * Host side of the phone ↔ game link:
 *  - phone → game: route state/swings/buttons into the input store of the seat the server stamped,
 *  - game → phone: forward haptic feedback for a side to that side's phone,
 *  - lifecycle: start / pause / restart commands.
 * Returns a function that detaches everything.
 */
export function attachHostRelay(socket: RelaySocket, roomId: string): () => void {
  const onInput = (payload: RelayedControllerInput) => {
    if (payload.roomId === roomId) inputFor(slotOf(payload)).setState(payload.state);
  };
  const onGesture = (payload: RelayedControllerGesture) => {
    if (payload.roomId === roomId) inputFor(slotOf(payload)).pushGesture(payload.gesture, payload.sequence);
  };
  const onButton = (payload: RelayedControllerButton) => {
    if (payload.roomId === roomId) inputFor(slotOf(payload)).setButton(payload.button, payload.pressed, payload.sequence);
  };
  const onConnected = (payload: ControllerConnectedPayload) => {
    if (payload.roomId !== roomId) return;
    const input = inputFor(slotOf(payload));
    // Reset this seat's sequence gates so a reloaded phone is not silenced by stale counters.
    input.resetSequences();
    input.setConnected(true);
  };
  const onDisconnected = (payload: ControllerDisconnectedPayload) => {
    if (payload.roomId === roomId) inputFor(slotOf(payload)).setConnected(false);
  };
  const onStarted = (payload: GameLifecyclePayload) => {
    if (payload.roomId === roomId) gameCommands.push('start');
  };
  const onPaused = (payload: GameLifecyclePayload) => {
    if (payload.roomId === roomId) gameCommands.push('pause');
  };
  const onRestarted = (payload: GameLifecyclePayload) => {
    if (payload.roomId === roomId) gameCommands.push('restart');
  };

  const handlers: Array<[string, Listener]> = [
    [ServerEvents.CONTROLLER_INPUT, onInput],
    [ServerEvents.CONTROLLER_GESTURE, onGesture],
    [ServerEvents.CONTROLLER_BUTTON, onButton],
    [ServerEvents.CONTROLLER_CONNECTED, onConnected],
    [ServerEvents.CONTROLLER_DISCONNECTED, onDisconnected],
    [ServerEvents.GAME_STARTED, onStarted],
    [ServerEvents.GAME_PAUSED, onPaused],
    [ServerEvents.GAME_RESTARTED, onRestarted],
  ];
  for (const [event, handler] of handlers) socket.on(event, handler);

  // Game → phone: hits, points and wickets buzz the right player's phone.
  const stopFeedback = gameFeedback.subscribe((event) => {
    if (!socket.connected) return;
    socket.volatile.emit(ClientEvents.HOST_FEEDBACK, { roomId, ...event });
  });

  return () => {
    for (const [event, handler] of handlers) socket.off(event, handler);
    stopFeedback();
  };
}
