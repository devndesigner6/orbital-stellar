import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_FEED, readingOf } from '../lib/reflector-reading.ts';

// Reflector uses 14 decimals; the contract trips strictly below $0.99 and ignores prices older than 30 minutes.
const ONE = 10n ** 14n;
const now = 1_800_000_000;
const at = (price, age = 60) => ({ value: { price, timestamp: BigInt(now - age) } });

test('a void result is no feed and a failed read is unavailable', () => {
  assert.equal(readingOf({ value: null }, ONE, now), NO_FEED);
  assert.equal(readingOf(null, ONE, now), NO_FEED);
  assert.equal(readingOf(undefined, ONE, now), null);
});

test('breaker trips strictly below $0.99, like the contract', () => {
  assert.equal(readingOf(at(ONE * 99n / 100n), ONE, now).tripped, false);
  assert.equal(readingOf(at(ONE * 99n / 100n - 1n), ONE, now).tripped, true);
  assert.equal(readingOf(at(ONE), ONE, now).price, '1.00000');
});

test('a price older than 30 minutes is stale and never shown as tripped', () => {
  const old = readingOf(at(ONE / 2n, 1_801), ONE, now);
  assert.equal(old.stale, true);
  assert.equal(old.tripped, false);
  assert.equal(readingOf(at(ONE, 1_800), ONE, now).stale, false);
});

test('a timestamp from the future or a non-positive price is unavailable', () => {
  assert.equal(readingOf(at(ONE, -61), ONE, now), null);
  assert.equal(readingOf(at(0n), ONE, now), null);
});
