import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gameBus } from '@/lib/gameBridge';
import { CricketMatch, FIELD } from './CricketMatch';
import type { ShotName } from './CricketPhysics';

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return (s / 4294967296) * 2 - 1;
  };
}

/** Plays one ball; `shot` null = leave it. Returns the result text and the run/wicket deltas. */
function playBall(m: CricketMatch, shot: ShotName | null, intensity: number, aim: number) {
  const before = m.debug().innings.at(-1)!;
  let swung = false;
  for (let t = 0; t < 40; t += 1 / 60) {
    m.update(1 / 60);
    const d = m.debug();
    if (d.step === 'delivery' && !swung && shot && d.ball.z < FIELD.contactZ + 0.15) {
      m.bat(shot, intensity, aim);
      swung = true;
    }
    if (d.step === 'result' || d.step === 'innings' || d.step === 'matchover') {
      const after = d.innings.find((i) => i.batting === before.batting)!;
      // Let the result phase finish so the next ball starts cleanly.
      for (let k = 0; k < 140 && m.debug().step === 'result'; k += 1) m.update(1 / 60);
      return { result: d.result, runs: after.runs - before.runs, wickets: after.wickets - before.wickets, balls: after.balls - before.balls };
    }
  }
  throw new Error('ball never finished');
}

test('cricket: runs always match what the ball physically did, and every ball is counted once', () => {
  const kinds: Array<ShotName | null> = ['drive', 'loft', 'pull', 'defend', null];
  let sixes = 0;
  let fours = 0;
  let wickets = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const m = new CricketMatch('medium', 'single', null, seeded(seed));
    m.begin();
    const shot = kinds[seed % kinds.length]!;
    const r = playBall(m, shot, 0.55 + ((seed * 3) % 5) / 10, ((seed % 7) - 3) / 3);
    assert.equal(r.balls, 1, `seed ${seed}: one ball bowled`);
    if (r.result.startsWith('Six')) {
      assert.equal(r.runs, 6);
      sixes += 1;
    } else if (r.result.startsWith('Four')) {
      assert.equal(r.runs, 4);
      fours += 1;
    } else if (r.result.startsWith('Bowled') || r.result.startsWith('Caught')) {
      assert.equal(r.runs, 0);
      assert.equal(r.wickets, 1);
      wickets += 1;
    } else {
      assert.equal(r.wickets, 0, `seed ${seed}: ${r.result}`);
      assert.ok(r.runs >= 0 && r.runs <= 3, `seed ${seed}: ${r.result} → ${r.runs}`);
    }
    if (shot === null) assert.ok(r.runs === 0, 'leaving the ball never scores');
    if (shot === 'defend') assert.ok(r.runs <= 1 && r.wickets === 0, 'a blocked ball cannot be a boundary or a catch');
  }
  assert.ok(sixes > 0 && fours > 0 && wickets > 0, `variety: ${sixes} sixes, ${fours} fours, ${wickets} wickets`);
});

test('cricket solo: the scoreboard shows the batter runs against the target, never swapped', () => {
  const m = new CricketMatch('easy', 'single', null, seeded(11));
  m.begin();
  let total = 0;
  for (let i = 0; i < 4; i += 1) {
    const r = playBall(m, 'drive', 0.9, 0.3);
    total += r.runs;
    const snap = gameBus.getSnapshot();
    if (snap.phase === 'matchover') break;
    assert.equal(snap.player, total);
    assert.equal(snap.opponent, m.debug().target);
    assert.equal(snap.opponentLabel, 'Target');
  }
});

test('cricket versus: P1 bats first, P2 chases P1 + 1, and each side is credited only its own runs', () => {
  const m = new CricketMatch('medium', 'versus', null, seeded(5));
  m.begin();
  // P1's innings: leave every ball (CPU-planned deliveries stand in for P2's phone; auto-release after 8 s).
  let guard = 0;
  while (m.debug().innings.length === 1 && guard++ < 40) {
    const r = playBall(m, 'drive', 0.9, guard % 2 ? 0.5 : -0.5);
    if (m.debug().step === 'innings' || m.debug().innings.length > 1) break;
    void r;
  }
  const first = m.debug().innings[0]!;
  assert.ok(first.balls === FIELD.balls || first.wickets === FIELD.wickets, 'P1 innings ends on balls or wickets');
  assert.equal(m.debug().target, first.runs + 1);
  const snap = gameBus.getSnapshot();
  assert.equal(snap.player, first.runs);
  assert.equal(snap.opponent, 0);
  // Innings break → P2 bats.
  for (let k = 0; k < 400 && m.debug().innings.length === 1; k += 1) m.update(1 / 60);
  assert.equal(m.debug().innings[1]!.batting, 'opponent');
  const r = playBall(m, 'loft', 1, 0);
  const after = gameBus.getSnapshot();
  assert.equal(after.player, first.runs, 'P1 total never changes during P2 innings');
  assert.equal(after.opponent, Math.max(0, r.runs));
});
