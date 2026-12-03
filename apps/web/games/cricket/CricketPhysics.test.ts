import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CRICKET,
  bowlDelivery,
  hitStumps,
  inStrikeZone,
  scoreFromContact,
  stepBall,
  strikeBall,
  timingQuality,
} from './CricketPhysics';

test('a delivery reaches the strike zone near the crease', () => {
  let ball = bowlDelivery(0, CRICKET.creaseZ, 18);
  for (let i = 0; i < 120; i += 1) {
    ball = stepBall(ball, 1 / 60);
    if (ball.y <= 0) ball = { ...ball, y: 0, vy: Math.abs(ball.vy) * 0.55 };
    if (inStrikeZone(ball, 0)) break;
  }
  assert.equal(inStrikeZone(ball, 0), true);
});

test('clean lofted contact can score a six', () => {
  const ball = { x: 0, y: 0.8, z: CRICKET.creaseZ - 0.1, vx: 0, vy: 0, vz: -12 };
  const quality = timingQuality(ball, 0);
  assert.ok(quality > 0.7);
  const struck = strikeBall(ball, 'loft', 0.95, 0, quality);
  assert.ok(struck.vz > 0);
  assert.equal(scoreFromContact(quality, 'loft', 0.95), 6);
});

test('a ball on the stumps registers as bowled', () => {
  const ball = { x: 0, y: 0.4, z: CRICKET.stumpZ, vx: 0, vy: 0, vz: -10 };
  assert.equal(hitStumps(ball), true);
});
