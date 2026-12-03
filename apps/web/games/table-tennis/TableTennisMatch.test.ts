import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ControllerSlot } from '@motionplay/shared';
import { gameBus, gameCommands, gameFeedback } from '@/lib/gameBridge';
import type { Controls, HandCommand } from '../engine/controls';
import { TableTennisMatch } from './TableTennisMatch';
import { TABLE } from './TableTennisPhysics';

type Bot = 'returner' | 'idle' | 'early';

/** Fake controls: each slot is a scripted "phone". */
function fakeControls(match: () => TableTennisMatch | null, bots: Record<ControllerSlot, Bot>): Controls {
  const armed: Record<ControllerSlot, boolean> = { 1: true, 2: true };
  return {
    pauseRequested: false,
    restartRequested: false,
    endFrame() {},
    dispose() {},
    read(slot: ControllerSlot): HandCommand {
      const m = match();
      const ball = m?.frame.ball;
      const hand: HandCommand = { moveX: 0, moveY: 0, aim: 0, shot: null, intensity: 0.7, defend: false, action: false, phone: true };
      if (!m || !ball) return hand;
      const mySide = slot === 1 ? -1 : 1;
      // Follow the ball laterally (P2 faces the other way, so their "right" is −x).
      const x = Math.max(-1, Math.min(1, ball.x / (TABLE.halfWidth - 0.05)));
      hand.moveX = slot === 1 ? x : -x;
      hand.action = m.frame.phase === 'serve';
      if (bots[slot] === 'idle') return { ...hand, action: hand.action };
      if (bots[slot] === 'early') {
        // Swings while the ball is still on the far half, travelling toward them.
        const farAndComing = Math.sign(ball.z) === -mySide && Math.abs(ball.z) > 0.6 && Math.sign(ball.vz) === mySide;
        if (farAndComing && armed[slot]) {
          hand.shot = 'forehand';
          armed[slot] = false;
        }
        if (Math.sign(ball.vz) !== mySide) armed[slot] = true;
        return hand;
      }
      const coming = Math.sign(ball.z) === mySide && Math.sign(ball.vz) === mySide;
      if (coming && armed[slot]) {
        hand.shot = 'forehand';
        armed[slot] = false;
      }
      if (Math.sign(ball.vz) !== mySide) armed[slot] = true;
      return hand;
    },
  } as unknown as Controls;
}

function play(bots: Record<ControllerSlot, Bot>, seconds = 240) {
  let m: TableTennisMatch | null = null;
  const hits: Record<number, number> = { 1: 0, 2: 0 };
  const off = gameFeedback.subscribe((event) => {
    if (event.kind === 'hit') hits[event.slot] = (hits[event.slot] ?? 0) + 1;
  });
  m = new TableTennisMatch('medium', 'versus', fakeControls(() => m, bots));
  gameCommands.push('start');
  // Note: the bus still holds the previous match's 'matchover' until this match publishes.
  for (let t = 0; t < seconds; t += 1 / 60) {
    m.update(1 / 60);
    if (t > 1 && gameBus.getSnapshot().phase === 'matchover') break;
  }
  off();
  if (process.env.TT_DEBUG) console.log(JSON.stringify(bots), gameBus.getSnapshot().player, gameBus.getSnapshot().opponent, gameBus.getSnapshot().phase, hits);
  return { snap: gameBus.getSnapshot(), hits };
}

test('table tennis versus: a player who returns everything wins every point against one who never swings', () => {
  const p1 = play({ 1: 'returner', 2: 'idle' });
  assert.equal(p1.snap.phase, 'matchover');
  assert.equal(p1.snap.player, 11);
  assert.equal(p1.snap.opponent, 0);
  assert.equal(p1.snap.winner, 'player');

  const p2 = play({ 1: 'idle', 2: 'returner' });
  assert.equal(p2.snap.phase, 'matchover');
  assert.equal(p2.snap.opponent, 11, 'Player 2 is credited with their own points');
  assert.equal(p2.snap.player, 0);
  assert.equal(p2.snap.winner, 'opponent');
});

test('table tennis versus: two returners rally, and each hit buzzes the hitter’s own phone', () => {
  const { hits } = play({ 1: 'returner', 2: 'returner' }, 30);
  assert.ok(hits[1]! >= 5, `P1 hits ${hits[1]}`);
  assert.ok(hits[2]! >= 5, `P2 hits ${hits[2]}`);
});

test('table tennis rules: a swing made while the ball is still on the far half is an air shot', () => {
  const { snap, hits } = play({ 1: 'early', 2: 'returner' });
  assert.equal(snap.phase, 'matchover');
  assert.equal(snap.player, 0, 'early swings never win a point');
  assert.equal(snap.opponent, 11);
  // P1 only ever touches the ball on their own serves.
  const serves = 6;
  assert.ok(hits[1]! <= serves, `P1 hits ${hits[1]} should be serves only`);
});
