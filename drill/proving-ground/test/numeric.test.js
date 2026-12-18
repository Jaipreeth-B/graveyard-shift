'use strict';

const assert = require('node:assert');
const { isNumericLike, isMissing } = require('../src/numeric');

describe('isNumericLike', () => {
  it('counts numbers and numeric strings as numeric', () => {
    assert.strictEqual(isNumericLike(7), true);
    assert.strictEqual(isNumericLike('12'), true);
    assert.strictEqual(isNumericLike(' 3.5 '), true);
  });

  it('does not count text, undefined or NaN as numeric', () => {
    assert.strictEqual(isNumericLike('abc'), false);
    assert.strictEqual(isNumericLike(undefined), false);
    assert.strictEqual(isNumericLike(Number.NaN), false);
  });
});

describe('isMissing', () => {
  it('is true for values that cannot be read as a number', () => {
    assert.strictEqual(isMissing(undefined), true);
    assert.strictEqual(isMissing('abc'), true);
    assert.strictEqual(isMissing(Number.NaN), true);
  });

  it('is false for numbers, numeric strings and null', () => {
    assert.strictEqual(isMissing(4), false);
    assert.strictEqual(isMissing('12'), false);
    assert.strictEqual(isMissing(null), false);
  });
});
