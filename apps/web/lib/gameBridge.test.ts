import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyControllerState } from '@motionplay/shared';
import { gameBus, gameFeedback, gameInput, inputFor, resetAllInputs } from './gameBridge';

test('state and gesture sequences are independent — later state cannot drop an earlier swing', () => {
  gameInput.reset();
  gameInput.setState({ ...emptyControllerState(), sequence: 10, movement: { horizontal: 0.2, vertical: 0 } });
  gameInput.pushGesture({ type: 'FOREHAND_SWING', intensity: 0.8, confidence: 0.9, source: 'motion' }, 3);
  assert.equal(gameInput.latest(500)?.type, 'FOREHAND_SWING');
});

test('reconnect resets sequence gates so a reloaded phone is accepted', () => {
  gameInput.reset();
  gameInput.setState({ ...emptyControllerState(), sequence: 500 });
  // What GameShell does on CONTROLLER_CONNECTED for this seat.
  gameInput.resetSequences();
  gameInput.setConnected(true);
  gameInput.setState({ ...emptyControllerState(), sequence: 1, movement: { horizontal: -0.4, vertical: 0 } });
  assert.equal(gameInput.sample().movement.horizontal, -0.4);
});

test('takeLatest consumes the newest swing and discards older ones (no phantom shots later)', () => {
  gameInput.reset();
  gameInput.pushGesture({ type: 'FOREHAND_SWING', intensity: 0.7, confidence: 1, source: 'motion' }, 1);
  gameInput.pushGesture({ type: 'BACKHAND_SWING', intensity: 0.7, confidence: 1, source: 'motion' }, 2);
  const first = gameInput.takeLatest(500);
  assert.equal(first?.type, 'BACKHAND_SWING');
  assert.equal(gameInput.latest(500), null);
  assert.equal(gameInput.takeLatest(500), null);
});

test('each phone has its own input store — Player 2 swings never reach Player 1', () => {
  resetAllInputs();
  inputFor(2).pushGesture({ type: 'OVERHEAD_SMASH', intensity: 0.9, confidence: 1, source: 'motion' }, 7);
  inputFor(2).setState({ ...emptyControllerState(), sequence: 8, movement: { horizontal: 0.6, vertical: 0 } });
  assert.equal(inputFor(1).takeLatest(500), null);
  assert.equal(inputFor(1).sample().movement.horizontal, 0);
  assert.equal(inputFor(2).takeLatest(500)?.type, 'OVERHEAD_SMASH');
  assert.equal(inputFor(2).sample().movement.horizontal, 0.6);
  // Player 1's high sequence numbers do not gate Player 2.
  inputFor(1).setState({ ...emptyControllerState(), sequence: 9_000 });
  inputFor(2).setState({ ...emptyControllerState(), sequence: 9, movement: { horizontal: -0.3, vertical: 0 } });
  assert.equal(inputFor(2).sample().movement.horizontal, -0.3);
});

test('feedback for the far side only goes to a phone in versus; the CPU has no phone', () => {
  const sent: number[] = [];
  const off = gameFeedback.subscribe((event) => sent.push(event.slot));
  gameBus.reset('single');
  gameFeedback.send('player', 'hit');
  gameFeedback.send('opponent', 'hit');
  gameBus.reset('versus');
  gameFeedback.send('opponent', 'point-won');
  off();
  assert.deepEqual(sent, [1, 2]);
});
