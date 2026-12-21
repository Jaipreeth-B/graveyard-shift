const { resolve } = require('node:path');

module.exports = {
  ...require('./stryker.mathjs.cjs'),
  mutate: ['papaparse.js'],
  mochaOptions: {
    spec: ['tests/node-tests.js', 'tests/test-cases.js'],
    config: resolve(__dirname, 'mocha.papaparse.json'),
  },
  timeoutMS: 15000,
};
