import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InMemoryRoomManager } from './roomManager.js';

function manager() {
  let clock = 10_000;
  let ids = 0;
  let tokens = 0;
  const rooms = new InMemoryRoomManager({
    ttlMs: 1_000,
    hostGraceMs: 400,
    controllerGraceMs: 200,
    now: () => clock,
    createId: () => `ABCDE${String(++ids).padStart(3, 'F')}`,
    createToken: () => `token${++tokens}token${tokens}`.padEnd(16, 'a'),
  });
  return {
    rooms,
    advance(ms: number) {
      clock += ms;
    },
    now: () => clock,
  };
}

test('the host who creates a room can be joined by one controller', () => {
  const { rooms } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton' });
  assert.ok(room);
  const joined = rooms.claimController(room.id, 'phone-1', undefined, false);
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  const duplicate = rooms.claimController(room.id, 'phone-2', undefined, true);
  assert.equal(duplicate.ok, false);
  if (duplicate.ok) return;
  assert.equal(duplicate.code, 'CONTROLLER_TAKEN');
});

test('the same phone can refresh with its session token', () => {
  const { rooms } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton' });
  assert.ok(room);
  const first = rooms.claimController(room.id, 'phone-1', undefined, false);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const refreshed = rooms.claimController(room.id, 'phone-2', first.sessionToken, true);
  assert.equal(refreshed.ok, true);
  if (!refreshed.ok) return;
  assert.equal(refreshed.replacedSocketId, 'phone-1');
  assert.equal(refreshed.sessionToken, first.sessionToken);
});

test('a disconnect keeps the seat briefly, and an explicit leave frees it', () => {
  const { rooms, advance } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton' });
  assert.ok(room);
  const first = rooms.claimController(room.id, 'phone-1', undefined, false);
  assert.equal(first.ok, true);
  rooms.release(room.id, 'controller', 'phone-1', 'disconnect');
  const duringGrace = rooms.claimController(room.id, 'phone-2', undefined, false);
  assert.equal(duringGrace.ok, false);

  advance(250);
  const afterGrace = rooms.claimController(room.id, 'phone-2', undefined, false);
  assert.equal(afterGrace.ok, true);

  rooms.release(room.id, 'controller', 'phone-2', 'leave');
  const immediate = rooms.claimController(room.id, 'phone-3', undefined, false);
  assert.equal(immediate.ok, true);
});

test('expired rooms reject scans and are removed', () => {
  const { rooms, advance } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton' });
  assert.ok(room);
  advance(1_000);
  const claim = rooms.claimController(room.id, 'phone-1', undefined, false);
  assert.equal(claim.ok, false);
  if (claim.ok) return;
  assert.equal(claim.code, 'ROOM_EXPIRED');
  assert.equal(rooms.get(room.id), undefined);
});

test('stale controller samples are ignored and fresh ones extend the room', () => {
  const { rooms, now } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton' });
  assert.ok(room);
  assert.equal(rooms.recordInput(room.id, 1, 50, now()), true);
  assert.equal(rooms.recordInput(room.id, 1, 40, now()), false);
  assert.equal(rooms.recordInput(room.id, 1, 60, now()), true);
});

test('versus rooms seat two phones independently; single rooms refuse a second player', () => {
  const { rooms } = manager();
  const versus = rooms.create('host-1', { gameId: 'tennis', mode: 'versus' });
  assert.ok(versus);
  const p1 = rooms.claimController(versus.id, 'phone-1', undefined, false, undefined, 1);
  const p2 = rooms.claimController(versus.id, 'phone-2', undefined, false, undefined, 2);
  assert.equal(p1.ok, true);
  assert.equal(p2.ok, true);
  if (!p1.ok || !p2.ok) return;
  assert.equal(p1.slot, 1);
  assert.equal(p2.slot, 2);
  assert.notEqual(p1.sessionToken, p2.sessionToken);
  // The same phone cannot take both seats.
  const both = rooms.claimController(versus.id, 'phone-1', undefined, true, undefined, 2);
  assert.equal(both.ok, false);
  // P1's token never unlocks P2's seat.
  const stolen = rooms.claimController(versus.id, 'phone-3', p1.sessionToken, true, undefined, 2);
  assert.equal(stolen.ok, false);

  const single = rooms.create('host-2', { gameId: 'tennis', mode: 'single' });
  assert.ok(single);
  const extra = rooms.claimController(single.id, 'phone-9', undefined, false, undefined, 2);
  assert.equal(extra.ok, false);
  if (extra.ok) return;
  assert.equal(extra.code, 'ROOM_FULL');
});

test('input ordering is tracked per seat, so a fast Player 1 never silences Player 2', () => {
  const { rooms, now } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton', mode: 'versus' });
  assert.ok(room);
  assert.equal(rooms.recordInput(room.id, 1, 9_000, now()), true);
  // Player 2's phone clock is far behind Player 1's — still accepted.
  assert.equal(rooms.recordInput(room.id, 2, 100, now()), true);
  assert.equal(rooms.recordGesture(room.id, 2, 120, now()), true);
  assert.equal(rooms.recordGesture(room.id, 2, 110, now()), false);
  assert.equal(rooms.recordGesture(room.id, 1, 50, now()), true);
});

test('an abandoned display is swept after the host grace period', () => {
  const { rooms, advance } = manager();
  const room = rooms.create('host-1', { gameId: 'badminton' });
  assert.ok(room);
  rooms.release(room.id, 'host', 'host-1', 'disconnect');
  advance(401);
  const swept = rooms.sweep();
  assert.equal(swept.length, 1);
  assert.equal(rooms.count(), 0);
});

test('room creation stops at the configured capacity', () => {
  const rooms = new InMemoryRoomManager({
    maxRooms: 1,
    createId: () => 'ABCDEFGH',
    createToken: () => 'tokentokentokenaa',
  });
  assert.ok(rooms.create('host-1', { gameId: 'badminton' }));
  assert.equal(rooms.create('host-2', { gameId: 'badminton' }), null);
});

test('each create call stores the exact requested game id', () => {
  const { rooms } = manager();
  for (const gameId of ['badminton', 'table-tennis', 'tennis', 'cricket'] as const) {
    const room = rooms.create(`host-${gameId}`, { gameId, difficulty: 'hard' });
    assert.ok(room);
    assert.equal(room.gameId, gameId);
    assert.equal(room.difficulty, 'hard');
  }
});
