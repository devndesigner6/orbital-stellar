import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contractError, decodePool, positionRadius, radiusForTotal } from '../lib/orbital-v2.ts';

// Pool bytes read from the Testnet V2 contract at ledger 6138933. Expected values
// are what the contract's own `state()` and `band(id)` views returned for the same ledger.
const live = Buffer.from(readFileSync(new URL('./fixtures/v2-pool-6138933.b64', import.meta.url), 'utf8').trim(), 'base64');

test('decodes the live pool the same way the contract views report it', () => {
  const pool = decodePool(live);
  assert.equal(pool.fee, 100);
  assert.deepEqual(pool.reserves, [44999496n, 45000142n]);
  assert.equal(pool.bands.length, 31);
  assert.equal(pool.bands[15].r, 422172499683370625237n);
  assert.equal(pool.bands[30].r, 5121318923990408794n);
  assert.deepEqual(pool.bands.filter((band) => band.r > 0n).map((band) => band.id), [15, 30]);
  assert.deepEqual(pool.bands.filter((band) => band.interior).map((band) => band.id), [15, 30]);
  assert.equal(pool.bands.some((band) => band.pinned), false);
  assert.equal(pool.radiusTotal, pool.bands.reduce((sum, band) => sum + band.r, 0n));
});

test('rejects truncated or foreign byte strings', () => {
  assert.throws(() => decodePool(live.subarray(0, live.length - 32)), /layout/);
  assert.throws(() => decodePool(live.subarray(0, 31)), /aligned/);
  assert.throws(() => decodePool(new Uint8Array(0)), /aligned/);
});

test('reads a position radius from its first word', () => {
  const bytes = new Uint8Array(32 * 5);
  bytes[31] = 7;
  bytes[30] = 1;
  assert.equal(positionRadius(bytes), 263n);
});

test('sizes a deposit from a probe quote', () => {
  assert.equal(radiusForTotal(30n, 1000n, [10n, 20n]), 1000n);
  assert.equal(radiusForTotal(15n, 1000n, [10n, 20n]), 500n);
  assert.throws(() => radiusForTotal(0n, 1000n, [10n, 20n]));
  assert.throws(() => radiusForTotal(10n, 1000n, [0n, 0n]));
});

test('explains contract errors and falls back for unknown ones', () => {
  assert.match(contractError('HostError: Error(Contract, #4)', 'x'), /limit/);
  assert.match(contractError('HostError: Error(Contract, #21)', 'x'), /too many bands/);
  assert.equal(contractError('HostError: Error(Contract, #99)', 'fallback'), 'fallback');
  assert.equal(contractError(undefined, 'fallback'), 'fallback');
});
