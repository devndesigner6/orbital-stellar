import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { signedEnvelope } from '../lib/stellar-transaction.ts';

const owner = Keypair.random();
const destination = Keypair.random().publicKey();
function transaction(amount = '1', fee = '1000') {
  return new TransactionBuilder(new Account(owner.publicKey(), '1'), { fee, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination, asset: Asset.native(), amount }))
    .setTimebounds(0, 100).build();
}

test('accepts a wallet signature over the exact requested Stellar transaction', () => {
  const requested = transaction();
  const signed = transaction();
  signed.sign(owner);
  assert.equal(signedEnvelope(requested, signed.toXDR(), owner.publicKey()).hash().toString('hex'), requested.hash().toString('hex'));
});

test('rejects wallet responses that alter amounts or fees', () => {
  const requested = transaction();
  for (const altered of [transaction('2'), transaction('1', '9999')]) {
    altered.sign(owner);
    assert.throws(() => signedEnvelope(requested, altered.toXDR()), /does not match/);
  }
});

test('rejects unsigned, malformed and different-account wallet responses', () => {
  const requested = transaction();
  assert.throws(() => signedEnvelope(requested, requested.toXDR()), /unsigned/);
  assert.throws(() => signedEnvelope(requested, 'invalid-xdr'));
  requested.sign(owner);
  assert.throws(() => signedEnvelope(requested, requested.toXDR(), destination), /different account/);
});
