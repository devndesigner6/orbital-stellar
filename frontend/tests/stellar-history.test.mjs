import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { parseEvent } from '../lib/stellar-history.ts';
import { decimal } from '../lib/stellar-amounts.ts';

const alice = Keypair.random().publicKey();
const bob = Keypair.random().publicKey();
const sym = (s) => xdr.ScVal.scvSymbol(s);
const who = (g) => nativeToScVal(g, { type: 'address' });
const map = (o) => nativeToScVal(o, { type: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, ['symbol', typeof v === 'bigint' ? 'i128' : Array.isArray(v) ? null : 'u32']])) });
const ev = (topic, value, extra = {}) => ({ id: '1-1', txHash: 'ab'.repeat(32), ledger: 7, ledgerClosedAt: '2026-12-08T00:00:00Z', topic, value, inSuccessfulContractCall: true, ...extra });
const symbols = ['USDC', 'PYUSD'];

test('swap, mint and claim events become rows for their owner only', () => {
  const swap = ev([sym('swap'), who(alice)], map({ from: 0, to: 1, input: 10_000_000n, output: 9_990_000n, fee: 1000n }));
  assert.equal(parseEvent(swap, alice, symbols, decimal).detail, '1 USDC for 0.999 PYUSD');
  assert.equal(parseEvent(swap, alice, symbols, decimal).action, 'Swap');
  assert.equal(parseEvent(swap, bob, symbols, decimal), null);

  const amounts = xdr.ScVal.scvVec([nativeToScVal(5n, { type: 'i128' }), nativeToScVal(20_000_000n, { type: 'i128' })]);
  const mint = ev([sym('mint'), who(alice), nativeToScVal(30, { type: 'u32' })],
    xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: sym('amounts'), val: amounts }), new xdr.ScMapEntry({ key: sym('r'), val: nativeToScVal(1n, { type: 'i128' }) })]));
  assert.deepEqual(parseEvent(mint, alice, symbols, decimal), { id: '1-1', hash: 'ab'.repeat(32), ledger: 7, time: '2026-12-08T00:00:00Z', action: 'Add', detail: 'Band 30: 0.0000005 USDC + 2 PYUSD' });

  const claim = ev([sym('owed_claimed'), who(alice)], map({ asset: 1, amount: 30_000_000n }));
  assert.equal(parseEvent(claim, alice, symbols, decimal).detail, '3 PYUSD');
});

test('failed calls and unknown events are dropped, never faked', () => {
  const swap = ev([sym('swap'), who(alice)], map({ from: 0, to: 1, input: 1n, output: 1n, fee: 0n }), { inSuccessfulContractCall: false });
  assert.equal(parseEvent(swap, alice, symbols, decimal), null);
  assert.equal(parseEvent(ev([sym('tick_crossed'), nativeToScVal(3, { type: 'u32' })], xdr.ScVal.scvBool(true)), alice, symbols, decimal), null);
});
