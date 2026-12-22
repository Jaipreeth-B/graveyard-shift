module.exports = {
  ...require('./stryker.mathjs.cjs'),
  mutate: ['src/**/*.js'],
  mochaOptions: {
    spec: ['test/**/*.js'],
  },
  timeoutMS: 10000,
};
