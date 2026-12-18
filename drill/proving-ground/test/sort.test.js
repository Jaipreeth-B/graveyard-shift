'use strict';

const assert = require('node:assert');
const { sortIdsAsText, rankLabels } = require('../src/sort');

describe('sortIdsAsText', () => {
  it('sorts ids in text order', () => {
    assert.deepStrictEqual(sortIdsAsText([10, 9, 1]), [1, 10, 9]);
    assert.deepStrictEqual(sortIdsAsText([200, 3, 25]), [200, 25, 3]);
  });

  it('leaves the input unchanged', () => {
    const ids = [10, 9, 1];
    sortIdsAsText(ids);
    assert.deepStrictEqual(ids, [10, 9, 1]);
  });
});

describe('rankLabels', () => {
  it('orders badge codes as text', () => {
    assert.strictEqual(rankLabels([100, 20, 3]), '100 20 3');
    assert.strictEqual(rankLabels([5]), '5');
  });
});
