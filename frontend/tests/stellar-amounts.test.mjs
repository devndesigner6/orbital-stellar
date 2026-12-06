import test from 'node:test';
import assert from 'node:assert/strict';
import { units, decimal, minimumOutput, maximumInput } from '../lib/stellar-amounts.ts';

test('seven-decimal amounts round trip without floating point loss', () => {
  for (const value of ['0.0000001', '1', '10.1234567', '1000000000']) assert.equal(decimal(units(value)), value);
  assert.equal(decimal(0n), '0');
  assert.equal(decimal(-12345678n), '-1.2345678');
});

test('rejects malformed, zero, negative, excessive and overprecision inputs', () => {
  for (const value of ['', '0', '-1', '1e3', 'Infinity', 'NaN', '1.00000001', '1000000000.0000001', '1,000', '0x10']) assert.throws(() => units(value));
});

test('limits preserve conservative rounding and reject unsafe tolerances', () => {
  assert.equal(minimumOutput(10001n, 10), 9990n);
  assert.equal(maximumInput(10001n, 10), 10012n);
  for (const bps of [0, -1, 501, 1.5, NaN, Infinity]) {
    assert.throws(() => minimumOutput(100n, bps));
    assert.throws(() => maximumInput(100n, bps));
  }
  assert.throws(() => minimumOutput(1n, 10));
  for (let amount = 100n; amount < 200n; amount++) {
    assert.ok(minimumOutput(amount, 10) * 10000n <= amount * 9990n);
    assert.ok(maximumInput(amount, 10) * 10000n >= amount * 10010n);
  }
});
