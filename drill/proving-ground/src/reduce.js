'use strict';

/**
 * The largest number. Works for all-negative arrays ([-5, -2] -> -2) and throws a TypeError on an empty
 * array (there is no largest number); an initial value such as 0 or -Infinity would change both.
 * @param {number[]} nums
 * @returns {number}
 */
function maxOf(nums) {
  return nums.reduce((a, b) => (a > b ? a : b));
}

/**
 * The words joined by single spaces, with no leading space (['a', 'b'] -> 'a b'). Throws a TypeError on an
 * empty array; an initial value of '' would add a leading space.
 * @param {string[]} words
 * @returns {string}
 */
function joinWords(words) {
  return words.reduce((a, b) => a + ' ' + b);
}

module.exports = { maxOf, joinWords };
