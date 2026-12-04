import test from 'node:test';
import assert from 'node:assert/strict';
import { fen } from '../src/money-input.mjs';
import { HttpError } from '../src/core.mjs';

test('yuan input preserves exact fen conversion, trimming and maximum bounds', () => {
  for (const [input, expected] of [['12.5', 1250], [' 0.01 ', 1], [1.29, 129], ['100000000', 10000000000]]) {
    assert.equal(fen(input, '金额'), expected);
  }
  assert.equal(fen('10', '金额', 10), 1000);
  assert.throws(() => fen('10.01', '金额', 10), /金额超出允许范围/);
  assert.throws(() => fen('100000000.01', '金额'), /金额超出允许范围/);
});

test('invalid yuan input keeps the existing 400 error contract', () => {
  for (const value of ['0', '-1', '01', '1.234', '1e3', '', 'abc', '1,000', null, undefined, NaN, Infinity]) {
    assert.throws(() => fen(value, '金额'), error => error instanceof HttpError && error.status === 400 && error.message.startsWith('金额'));
  }
});
