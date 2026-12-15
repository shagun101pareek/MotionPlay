import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize } from './matchSummary';
import type { MatchLog } from './gameBridge';

test('summarize counts winners, errors and the most common way points were lost', () => {
  const log: MatchLog = {
    shots: { player: 12, opponent: 11 },
    points: [
      { winner: 'player', category: 'Ace', hint: 'The CPU could not return your serve', error: false, rally: 1 },
      { winner: 'opponent', category: 'Too late', hint: 'Too late · swing as the ball reaches the bat', error: false, rally: 6 },
      { winner: 'opponent', category: 'Into the net', hint: 'Your shot caught the net · tilt the phone up', error: true, rally: 9 },
      { winner: 'opponent', category: 'Too late', hint: 'Too late · swing as the ball reaches the bat', error: false, rally: 3 },
      { winner: 'player', category: 'Long', hint: "The CPU's shot missed the table", error: true, rally: 14 },
    ],
  };
  const s = summarize(log);
  assert.equal(s.points, 5);
  assert.equal(s.longestRally, 14);
  assert.deepEqual(s.winners, { player: 1, opponent: 2 });
  assert.deepEqual(s.errors, { player: 1, opponent: 1 });
  assert.deepEqual(s.aces, { player: 1, opponent: 0 });
  assert.deepEqual(s.weakness, { category: 'Too late', count: 2, tip: 'swing as the ball reaches the bat' });
});

test('a single lost point is not reported as a weakness', () => {
  const s = summarize({
    shots: { player: 1, opponent: 2 },
    points: [{ winner: 'opponent', category: 'Wide', hint: 'Your shot missed the table', error: true, rally: 2 }],
  });
  assert.equal(s.weakness, null);
});
