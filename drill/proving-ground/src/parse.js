'use strict';

/**
 * Parses a base-10 integer prefix: '42px' -> 42, 'abc' -> NaN.
 * @param {string} s
 * @returns {number}
 */
function toInt(s) {
  return parseInt(s, 10);
}

/**
 * Parses a decimal prefix: '3.5kg' -> 3.5, 'abc' -> NaN.
 * @param {string} s
 * @returns {number}
 */
function toFloat(s) {
  return parseFloat(s);
}

module.exports = { toInt, toFloat };
