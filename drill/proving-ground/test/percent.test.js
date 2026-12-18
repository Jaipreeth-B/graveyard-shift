'use strict';

const assert = require('node:assert');
const { clampPercent } = require('../src/percent');

describe('clampPercent', () => {
  it('reads a percentage', () => {
    assert.strictEqual(clampPercent('50'), 50);
  });
});
