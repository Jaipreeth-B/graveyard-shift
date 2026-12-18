'use strict';

/**
 * True when the input converts to a finite number: '5' and 5 are finite, 'abc' and Infinity are not.
 * Form fields arrive as strings, so the conversion is intended (Number.isFinite('5') is false).
 * @param {*} value
 * @returns {boolean}
 */
function isFiniteInput(value) {
  return isFinite(value);
}

/**
 * True when the value can be used as an amount: it converts to a finite number and is not the empty string.
 * By design null is accepted and counts as 0 (an untouched optional field), so isUsableAmount(null) is true,
 * and numeric strings such as '7' are accepted.
 * @param {*} value
 * @returns {boolean}
 */
function isUsableAmount(value) {
  return isFinite(value) && value !== '';
}

module.exports = { isFiniteInput, isUsableAmount };
