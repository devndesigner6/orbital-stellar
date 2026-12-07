import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptsForOwner, storedReceipts } from '../lib/stellar-receipts.ts';

test('cached receipts are validated and only visible to the connected account', () => {
  const alice = { hash: 'a'.repeat(64), owner: 'ALICE', action: 'Swap', time: 1, status: 'Confirmed' };
  const bob = { ...alice, hash: 'b'.repeat(64), owner: 'BOB' };
  const cached = storedReceipts(JSON.stringify([alice, bob, { ...alice, hash: 'bad' }]));
  assert.deepEqual(cached, [alice, bob]);
  assert.deepEqual(receiptsForOwner(cached, ''), []);
  assert.deepEqual(receiptsForOwner(cached, 'ALICE'), [alice]);
  assert.deepEqual(receiptsForOwner(cached, 'BOB'), [bob]);
  assert.deepEqual(storedReceipts('{broken'), []);
});
