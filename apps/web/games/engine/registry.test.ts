import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adapterOwnsRenderer, assertIndependentRegistry, getAdapter, registeredGameIds, resolveGameId } from './registry';

test('every playable game has an independent registry entry', () => {
  assertIndependentRegistry();
  assert.deepEqual([...registeredGameIds()], ['badminton', 'table-tennis', 'tennis', 'cricket']);
});

test('selecting one game cannot resolve another game runtime', () => {
  for (const id of registeredGameIds()) {
    assert.equal(adapterOwnsRenderer(id, id), true);
    for (const other of registeredGameIds()) {
      if (other !== id) assert.equal(adapterOwnsRenderer(id, other), false, `${id} must not own ${other}`);
    }
  }
});

test('unknown ids never resolve and never default to another game', () => {
  assert.equal(resolveGameId('golf'), null);
  assert.equal(resolveGameId(undefined), null);
  assert.equal(resolveGameId('table-tennis'), 'table-tennis');
  assert.equal(resolveGameId('badminton'), 'badminton');
  assert.notEqual(getAdapter('cricket').id, 'table-tennis');
  assert.notEqual(getAdapter('badminton').key, getAdapter('tennis').key);
});
