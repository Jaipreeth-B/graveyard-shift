'use strict';

/**
 * True when the value can be read as a number. The global isNaN converts its argument first, so numeric
 * strings such as '12' and ' 3.5 ' count as numeric, while 'abc' and undefined do not.
 * Number.isNaN does not convert: it would call 'abc' numeric.
 * @param {*} value
 * @returns {boolean}
 */
function isNumericLike(value) {
  return !isNaN(value);
}

/**
 * True when the value cannot be read as a number (it converts to NaN): undefined and 'abc' are missing,
 * '12' and null (reads as 0) are not. Number.isNaN does not convert and would call undefined present.
 * @param {*} value
 * @returns {boolean}
 */
function isMissing(value) {
  return isNaN(value);
}

module.exports = { isNumericLike, isMissing };
