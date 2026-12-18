'use strict';

const assert = require('node:assert');
const { maxOf, joinWords } = require('../src/reduce');

describe('maxOf', () => {
  it('finds the largest number, also when all are negative', () => {
    assert.strictEqual(maxOf([3, 8, 1]), 8);
    assert.strictEqual(maxOf([-5, -2]), -2);
  });

  it('throws a TypeError on an empty array', () => {
    assert.throws(() => maxOf([]), TypeError);
  });
});

describe('joinWords', () => {
  it('joins with single spaces and no leading space', () => {
    assert.strictEqual(joinWords(['a', 'b']), 'a b');
    assert.strictEqual(joinWords(['solo']), 'solo');
  });

  it('throws a TypeError on an empty array', () => {
    assert.throws(() => joinWords([]), TypeError);
  });
});
