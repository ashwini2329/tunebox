import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromList, insert, move, remove, shuffleUpcoming } from '../lib/queue.ts';

const track = (id) => ({ id });
const list = ['a', 'b', 'c', 'd'].map(track);
const ids = (queue) => queue.tracks.map((t) => t.id).join('');
const current = (queue) => queue.tracks[queue.index].id;

test('playing from a list queues the whole list at that track', () => {
  const queue = fromList(list, list[2]);
  assert.equal(ids(queue), 'abcd');
  assert.equal(current(queue), 'c');
});

test('play next and add to queue never duplicate a track', () => {
  const queue = fromList(list, list[1]);
  assert.equal(ids(insert(queue, track('d'), 'next')), 'abdc');
  assert.equal(ids(insert(queue, track('a'), 'end')), 'bcda');
  assert.equal(current(insert(queue, track('a'), 'end')), 'b');
  assert.equal(insert(queue, track('b'), 'next'), queue);
});

test('removing keeps the current track current', () => {
  const queue = fromList(list, list[2]);
  assert.equal(current(remove(queue, 'a')), 'c');
  // Removing the current track moves on to the one after it
  assert.equal(current(remove(queue, 'c')), 'd');
});

test('only upcoming tracks move or shuffle', () => {
  const queue = fromList(list, list[1]);
  assert.equal(ids(move(queue, 3, 2)), 'abdc');
  assert.equal(move(queue, 0, 2), queue);
  assert.equal(move(queue, 2, 1), queue);
  assert.equal(ids(shuffleUpcoming(queue, () => 0)), 'abdc');
});
