'use strict';

/**
 * Sorts ids as text, the order the admin screen has always shown them in: [10, 9, 1] -> [1, 10, 9].
 * Text order is intended (ids are labels, not quantities). The input array is not changed.
 * @param {number[]} ids
 * @returns {number[]}
 */
function sortIdsAsText(ids) {
  return ids.slice().sort();
}

/**
 * Badge text for status codes, ordered as text the way the badge bar shows them: [100, 20, 3] -> '100 20 3'.
 * @param {number[]} codes
 * @returns {string}
 */
function rankLabels(codes) {
  return codes.slice().sort().join(' ');
}

module.exports = { sortIdsAsText, rankLabels };
