import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOpponent, opponentStrike, trackOpponent } from './TableTennisAI';
import {
  TABLE,
  canStrike,
  emptyFacts,
  hitAssistReady,
  onBounce,
  ruleDead,
  serveStrike,
  serverFor,
  stepTableTennis,
  strike,
  sweptCanStrike,
  tossBall,
  winnerOf,
  type Ball,
} from './TableTennisPhysics';

function settleBounce(ball: Ball, side: 'player' | 'opponent', seconds = 2.5): { ball: Ball; bounces: number } {
  let sample = ball;
  let bounces = 0;
  for (let i = 0; i < seconds * 120; i += 1) {
    const step = stepTableTennis(sample, 1 / 120);
    sample = step.ball;
    if (step.event === 'table' && step.side === side) {
      bounces += 1;
      break;
    }
    if (step.event === 'net' || step.event === 'floor') break;
  }
  return { ball: sample, bounces };
}

test('player successfully hits the ball after a bounce', () => {
  const incoming = strike(
    { x: 0, y: 1.0, z: 1.0, vx: 0, vy: 0.1, vz: 2.4, spin: 0, topspin: 0.3 },
    { kind: 'forehand', intensity: 0.6, angle: 0, aimError: 0, height: 0.4, side: 'opponent' },
  );
  const landed = settleBounce(incoming, 'player');
  assert.equal(landed.bounces, 1);
  assert.equal(canStrike(landed.ball, landed.ball.x, 'player', true, { player: 1, opponent: 0 }), true);
  const returned = strike(landed.ball, {
    kind: 'forehand',
    intensity: 0.7,
    angle: 0,
    aimError: 0,
    height: 0.45,
    side: 'player',
  });
  assert.ok(returned.vz > 0);
  const far = settleBounce(returned, 'opponent');
  assert.equal(far.bounces, 1);
});

test('opponent successfully returns the ball', () => {
  const state = createOpponent();
  state.live = true;
  state.reaction = 0;
  state.x = 0.1;
  const ball: Ball = { x: 0.1, y: 0.95, z: 1.05, vx: 0, vy: 0.3, vz: 2.2, spin: 0, topspin: 0.2 };
  const shot = opponentStrike(
    state,
    { ball, hitter: 'player', bounces: { player: 0, opponent: 1 }, flight: 'rally', difficulty: 'medium' },
    () => 0.1,
  );
  assert.ok(shot);
  assert.equal(shot!.side, 'opponent');
  const returned = strike(ball, shot!);
  assert.ok(returned.vz < 0);
});

test('player miss awards the opponent a point exactly once via double bounce', () => {
  const facts = emptyFacts('rally', 'opponent');
  const first = onBounce(facts, 'player');
  assert.equal(first.ruling.result, 'play');
  const second = onBounce(first.facts, 'player');
  assert.equal(second.ruling.result, 'point');
  assert.equal(second.ruling.winner, 'opponent');
});

test('opponent miss awards the player a point', () => {
  const facts = emptyFacts('rally', 'player');
  const first = onBounce(facts, 'opponent');
  assert.equal(first.ruling.result, 'play');
  const second = onBounce(first.facts, 'opponent');
  assert.equal(second.ruling.winner, 'player');
});

test('a rally contains multiple successful returns', () => {
  let ball = serveStrike(tossBall('player', 0), {
    kind: 'forehand',
    intensity: 0.55,
    angle: 0,
    aimError: 0,
    height: 0.4,
    side: 'player',
  });
  // Serve: own half then far half.
  let sample = ball;
  const bounces = { player: 0, opponent: 0 };
  for (let i = 0; i < 400; i += 1) {
    const step = stepTableTennis(sample, 1 / 120);
    sample = step.ball;
    if (step.event === 'table' && step.side) bounces[step.side] += 1;
    if (bounces.opponent >= 1) break;
  }
  assert.ok(bounces.player >= 1 && bounces.opponent >= 1);

  // Opponent return.
  ball = strike(sample, {
    kind: 'backhand',
    intensity: 0.6,
    angle: 0,
    aimError: 0,
    height: 0.4,
    side: 'opponent',
  });
  const playerLand = settleBounce(ball, 'player');
  assert.equal(playerLand.bounces, 1);

  // Player return.
  ball = strike(playerLand.ball, {
    kind: 'forehand',
    intensity: 0.65,
    angle: 0,
    aimError: 0,
    height: 0.45,
    side: 'player',
  });
  const oppLand = settleBounce(ball, 'opponent');
  assert.equal(oppLand.bounces, 1);
});

test('dead ball after miss awards exactly one side', () => {
  const ruling = ruleDead(emptyFacts('rally', 'player'));
  assert.equal(ruling.result, 'point');
  assert.equal(ruling.winner, 'opponent');
});

test('next serve alternates every two points and every point at deuce', () => {
  assert.equal(serverFor(0, 0), 'player');
  assert.equal(serverFor(1, 0), 'player');
  assert.equal(serverFor(2, 0), 'opponent');
  assert.equal(serverFor(10, 10), 'player');
  assert.equal(serverFor(11, 10), 'opponent');
});

test('match ends first to 11 win by 2', () => {
  assert.equal(winnerOf(11, 9), 'player');
  assert.equal(winnerOf(11, 10), null);
  assert.equal(winnerOf(12, 10), 'player');
});

test('swept collision catches a ball that tunnels between frames', () => {
  const prev: Ball = { x: 0, y: 0.95, z: -0.9, vx: 0, vy: 0, vz: -8, spin: 0, topspin: 0 };
  const next: Ball = { x: 0, y: 0.95, z: -1.3, vx: 0, vy: 0, vz: -8, spin: 0, topspin: 0 };
  assert.equal(sweptCanStrike(prev, next, 0, 'player', true, { player: 1, opponent: 0 }), true);
});

test('hit assist never allows a volley: the ball must bounce on your half first', () => {
  const ball: Ball = { x: 0.05, y: 0.92, z: -0.55, vx: 0, vy: 0.2, vz: -2.0, spin: 0, topspin: 0.2 };
  assert.equal(hitAssistReady(ball, 0, 'player', { player: 0, opponent: 1 }, 0.2), false);
  assert.equal(hitAssistReady(ball, 0, 'player', { player: 1, opponent: 1 }, 0.2), true);
});

test('AI does not animate a miss without returning a shot', () => {
  const state = createOpponent();
  state.live = true;
  state.reaction = 0;
  state.mistake = true;
  state.x = 0;
  const ball: Ball = { x: 0, y: 0.95, z: 1.05, vx: 0, vy: 0.2, vz: 2, spin: 0, topspin: 0.2 };
  // Force the miss branch (random < 0.4).
  const miss = opponentStrike(
    state,
    { ball, hitter: 'player', bounces: { player: 0, opponent: 1 }, flight: 'rally', difficulty: 'easy' },
    () => 0.1,
  );
  assert.equal(miss, null);
  assert.equal(state.swinging, false);

  // Non-miss mistake still contacts with a wide/weak return.
  state.mistake = true;
  state.cooldown = 0;
  const weak = opponentStrike(
    state,
    { ball, hitter: 'player', bounces: { player: 0, opponent: 1 }, flight: 'rally', difficulty: 'easy' },
    () => 0.9,
  );
  assert.ok(weak);
  assert.equal(state.swinging, true);
});

test('difficulty changes AI reaction and speed', () => {
  const easy = createOpponent();
  const hard = createOpponent();
  const ball: Ball = { x: 0.6, y: 1, z: 0.3, vx: 0, vy: 0.2, vz: 3, spin: 0, topspin: 0.3 };
  trackOpponent(easy, { ball, hitter: 'player', bounces: { player: 0, opponent: 0 }, flight: 'rally', difficulty: 'easy' }, 0.05, () => 0.5);
  trackOpponent(hard, { ball, hitter: 'player', bounces: { player: 0, opponent: 0 }, flight: 'rally', difficulty: 'hard' }, 0.05, () => 0.5);
  assert.ok(easy.reaction > hard.reaction);
});

test('ball visibly bounces upward on table contact', () => {
  const step = stepTableTennis(
    { x: 0, y: TABLE.surfaceY + 0.05, z: -0.4, vx: 0, vy: -1.2, vz: 1, spin: 0, topspin: 0.2 },
    0.04,
  );
  assert.equal(step.event, 'table');
  assert.ok(step.ball.vy > 0);
});
