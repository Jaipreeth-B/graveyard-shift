'use strict';

const assert = require('node:assert');
const { isFiniteInput, isUsableAmount } = require('../src/finite');

describe('isFiniteInput', () => {
  it('accepts finite numbers and numeric strings', () => {
    assert.strictEqual(isFiniteInput(5), true);
    assert.strictEqual(isFiniteInput('5'), true);
  });

  it('rejects text and infinities', () => {
    assert.strictEqual(isFiniteInput('abc'), false);
    assert.strictEqual(isFiniteInput(Infinity), false);
  });
});

describe('isUsableAmount', () => {
  it('accepts numbers, numeric strings and null (counts as 0)', () => {
    assert.strictEqual(isUsableAmount(12), true);
    assert.strictEqual(isUsableAmount('7'), true);
    assert.strictEqual(isUsableAmount(null), true);
  });

  it('rejects the empty string, text and infinities', () => {
    assert.strictEqual(isUsableAmount(''), false);
    assert.strictEqual(isUsableAmount('abc'), false);
    assert.strictEqual(isUsableAmount(-Infinity), false);
  });
});
