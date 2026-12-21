const { resolve } = require('node:path');

module.exports = {
  plugins: [resolve(__dirname, '../tools/math-mutation/node_modules/@stryker-mutator/mocha-runner/dist/src/index.js')],
  testRunner: 'mocha',
  mutate: ['src/**/*.js'],
  mochaOptions: {
    spec: ['test/unit-tests/**/*.test.js'],
  },
  coverageAnalysis: 'perTest',
  concurrency: 2,
  timeoutMS: 60000,
  disableTypeChecks: false,
  jsonReporter: {
    fileName: 'reports/mutation.json',
  },
  reporters: ['clear-text', 'json'],
};
