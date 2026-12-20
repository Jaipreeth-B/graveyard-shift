'use strict';

const assert = require('node:assert');
const { toInt, toFloat } = require('../src/parse');

describe('toInt', () => {
  it('parses a base-10 integer prefix', () => {
    assert.strictEqual(toInt('42'), 42);
    assert.strictEqual(toInt('42px'), 42);
    assert.strictEqual(toInt('010'), 10);
    assert.ok(Number.isNaN(toInt('abc')));
    assert.strictEqual(toInt(null), 0);
  });
});

describe('toFloat', () => {
  it('parses a decimal prefix', () => {
    assert.strictEqual(toFloat('3.5'), 3.5);
    assert.strictEqual(toFloat('3.5kg'), 3.5);
    assert.ok(Number.isNaN(toFloat('abc')));
    assert.strictEqual(toFloat(null), 0);
  });
});
