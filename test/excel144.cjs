const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

module.exports = async function excel144(Parser) {
  assert.ok(Parser && typeof Parser.parseStream === 'function', 'Parser must be an Xform instance');

  const splitXml = Readable.from(['<integer>4<!--split-->', '2</integer>']);
  const splitValue = await Parser.parseStream(splitXml);
  assert.strictEqual(splitValue, 42);

  const plainXml = Readable.from(['<integer>42</integer>']);
  const plainValue = await Parser.parseStream(plainXml);
  assert.strictEqual(plainValue, 42);

  return splitValue;
};
