module.exports = {
  ...require('./stryker.mathjs.cjs'),
  mutate: ['*.js'],
  mochaOptions: {
    spec: ['test/*.js'],
  },
  timeoutMS: 10000,
};
