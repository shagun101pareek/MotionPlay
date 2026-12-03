import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gameCommands } from '@/lib/gameBridge';
import { badmintonSpec } from '../badminton/badmintonSpec';
import { tennisSpec } from '../tennis/tennisSpec';
import { RallyMatch, tennisLabels, tennisPoint, type RallySpec } from './rally';
import type { ShotKind } from './controls';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

const DT = 1 / 60;

/**
 * Two scripted players. `returns[side]` = how many more shots that side will play before it
 * stops swinging. The side that stops must lose the point to the last hitter.
 */
function playPoint(spec: RallySpec, seed: number, kinds: ShotKind[], aim: number, intensity: number, stopper: 'player' | 'opponent', shotsBeforeStop: number) {
  const match = new RallyMatch(spec, 'medium', 'versus', null, seeded(seed));
  gameCommands.drain();
  gameCommands.push('start');
  match.update(DT);
  let hits = 0;
  let lastHitter: string | null = null;
  for (let frame = 0; frame < 60 * 30; frame += 1) {
    const st = match.debug();
    if (st.phase === 'serve') match.swing(st.server, 'forehand', intensity, aim);
    if (st.phase === 'playing') {
      for (const side of ['player', 'opponent'] as const) {
        if (side === st.hitter) continue;
        const onHalf = side === 'player' ? st.ball.z < spec.court.netZ : st.ball.z > spec.court.netZ;
        if (!onHalf) continue;
        if (side === stopper && hits >= shotsBeforeStop) continue;
        // Like a person: swing when the ball is close, not the instant it is barely in reach.
        const me = (match as unknown as { frame: { players: Record<string, { x: number; z: number }> } }).frame.players[side]!;
        const dist = Math.hypot(st.ball.x - me.x, st.ball.z - me.z);
        if (dist < spec.reach * 0.6 || (side === 'player' ? st.ball.vz < 0 && st.ball.z < me.z : st.ball.vz > 0 && st.ball.z > me.z)) {
          match.swing(side, kinds[hits % kinds.length]!, intensity, aim);
        }
      }
    }
    match.update(DT);
    const after = match.debug();
    if (after.hitter !== lastHitter && after.phase === 'playing') {
      lastHitter = after.hitter;
      hits += 1;
    }
    if (after.lastPoint) return { ...after.lastPoint, hits };
  }
  throw new Error('point never ended');
}

for (const spec of [badmintonSpec, tennisSpec]) {
  test(`${spec.id}: a clean shot the receiver never touches always scores for the hitter`, () => {
    const failures: string[] = [];
    const rallyLengths: number[] = [];
    let seed = 1;
    for (const kinds of [['forehand'], ['backhand'], ['smash'], ['flick'], ['forehand', 'backhand', 'smash', 'flick']] as ShotKind[][]) {
      for (const aim of [-1, -0.5, 0, 0.5, 1]) {
        for (const intensity of [0.3, 0.7, 1]) {
          for (const stopper of ['player', 'opponent'] as const) {
            const point = playPoint(spec, seed++, kinds, aim, intensity, stopper, 3);
            rallyLengths.push(point.hits);
            const expected = stopper === 'player' ? 'opponent' : 'player';
            if (point.winner !== expected || point.hitter !== expected) {
              failures.push(`${kinds.join('+')} aim=${aim} int=${intensity} stopper=${stopper}: winner=${point.winner} hitter=${point.hitter} reason=${point.reason} shot=${point.shot} q=${point.quality.toFixed(2)}`);
            }
          }
        }
      }
    }
    assert.deepEqual(failures, [], `${failures.length} misattributed points:\n${failures.slice(0, 12).join('\n')}`);
    // The scenario must really be a rally: both bots trade shots before one stops.
    assert.ok(rallyLengths.every((n) => n >= 3), `short rallies: ${rallyLengths.filter((n) => n < 3).length}/${rallyLengths.length}`);
  });

  test(`${spec.id}: points are only ever awarded to the side that earned them`, () => {
    // Long rallies with both players perfect, then one stops: winner must equal the last hitter.
    for (let seed = 100; seed < 130; seed += 1) {
      const point = playPoint(spec, seed, ['forehand', 'backhand'], ((seed % 5) - 2) / 2, 0.7, seed % 2 ? 'player' : 'opponent', 6);
      assert.equal(point.winner, point.hitter, `seed ${seed}: ${JSON.stringify(point)}`);
    }
  });
}

test('tennis scoring counts 15/30/40, deuce and advantage correctly', () => {
  let points = { player: 0, opponent: 0 };
  for (let i = 0; i < 3; i += 1) points = tennisPoint(points, 'player').points;
  for (let i = 0; i < 3; i += 1) points = tennisPoint(points, 'opponent').points;
  assert.deepEqual(tennisLabels(points), { player: '40', opponent: '40' });
  let result = tennisPoint(points, 'player');
  assert.deepEqual(tennisLabels(result.points), { player: 'AD', opponent: '40' });
  result = tennisPoint(result.points, 'opponent');
  assert.deepEqual(tennisLabels(result.points), { player: '40', opponent: '40' });
  result = tennisPoint(result.points, 'opponent');
  result = tennisPoint(result.points, 'opponent');
  assert.equal(result.gameWon, true);
});

for (const spec of [badmintonSpec, tennisSpec]) {
  test(`${spec.id}: vs CPU every point follows the rules (in → hitter, out/net/fault → receiver)`, () => {
    const tally = { player: 0, opponent: 0 };
    const reasons = new Map<string, number>();
    for (let seed = 500; seed < 540; seed += 1) {
      const match = new RallyMatch(spec, 'medium', 'single', null, seeded(seed));
      gameCommands.drain();
      gameCommands.push('start');
      match.update(DT);
      let seen = 0;
      const humanRng = seeded(seed * 7);
      let fumble = false;
      let lastHitter = '';
      for (let frame = 0; frame < 60 * 90 && seen < 6; frame += 1) {
        const st = match.debug();
        if (st.phase === 'matchover') break;
        if (st.phase === 'serve' && st.server === 'player') match.swing('player', 'forehand', 0.7, 0.3);
        if (st.hitter !== lastHitter) {
          lastHitter = st.hitter;
          // A person misses roughly one ball in eight.
          fumble = humanRng() > 0.75;
        }
        if (st.phase === 'playing' && st.hitter === 'opponent' && st.ball.z < spec.court.netZ && !fumble) {
          const me = (match as unknown as { frame: { players: Record<string, { x: number; z: number }> } }).frame.players.player!;
          if (Math.hypot(st.ball.x - me.x, st.ball.z - me.z) < spec.reach * 0.6) {
            match.swing('player', (['forehand', 'backhand', 'smash', 'flick'] as const)[frame % 4]!, 0.75, ((frame % 7) - 3) / 3);
          }
        }
        const before = match.debug().lastPoint;
        match.update(DT);
        const point = match.debug().lastPoint;
        if (point && point !== before) {
          seen += 1;
          tally[point.winner] += 1;
          reasons.set(point.reason, (reasons.get(point.reason) ?? 0) + 1);
          if (['In', 'Winner'].includes(point.reason)) assert.equal(point.winner, point.hitter, JSON.stringify(point));
          else assert.notEqual(point.winner, point.hitter, JSON.stringify(point));
        }
      }
    }
    const total = tally.player + tally.opponent;
    assert.ok(total >= 150, `only ${total} points played`);
    // Medium CPU should be competitive, not hopeless and not a pushover.
    assert.ok(tally.opponent > total * 0.1, `CPU never wins: ${JSON.stringify(tally)}`);
    assert.ok(tally.player > total * 0.2, `player can never win: ${JSON.stringify(tally)} ${JSON.stringify([...reasons])}`);
  });
}
