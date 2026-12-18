'use strict';

/**
 * Reads a percentage from text such as '50' or '12px' (the numeric prefix) and clamps it to 0..100.
 * @param {string} v
 * @returns {number}
 */
function clampPercent(v) {
  const n = parseFloat(v);
  if (n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

module.exports = { clampPercent };
