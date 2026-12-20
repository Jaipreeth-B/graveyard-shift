'use strict';

/**
 * Parses a base-10 integer prefix: '42px' -> 42, 'abc' -> NaN; null is zero.
 * @param {string|null} s
 * @returns {number}
 */
function toInt(s) {
  return s === null ? 0 : parseInt(s, 10);
}

/**
 * Parses a decimal prefix: '3.5kg' -> 3.5, 'abc' -> NaN; null is zero.
 * @param {string|null} s
 * @returns {number}
 */
function toFloat(s) {
  return s === null ? 0 : parseFloat(s);
}

module.exports = { toInt, toFloat };
