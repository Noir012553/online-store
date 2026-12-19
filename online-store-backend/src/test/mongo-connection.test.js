const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveMongoUri } = require('../config/mongoUri');

test('candidate mode requires the read-only Mongo URI instead of falling back to MONGO_URI', () => {
  assert.throws(
    () => resolveMongoUri(undefined, {
      DEPLOYMENT_CANDIDATE_READ_ONLY: 'true',
      MONGO_URI: 'mongodb://writer',
    }),
    /MONGO_READ_ONLY_URI is required in candidate mode/,
  );
});

test('candidate mode only accepts its configured read-only Mongo URI', () => {
  const env = {
    DEPLOYMENT_CANDIDATE_READ_ONLY: 'true',
    MONGO_URI: 'mongodb://writer',
    MONGO_READ_ONLY_URI: 'mongodb://reader',
  };

  assert.equal(resolveMongoUri(undefined, env), 'mongodb://reader');
  assert.throws(
    () => resolveMongoUri('mongodb://writer', env),
    /Candidate mode only allows MONGO_READ_ONLY_URI/,
  );
});

test('normal mode preserves explicit URI and MONGO_URI fallback behavior', () => {
  assert.equal(resolveMongoUri('mongodb://explicit', { MONGO_URI: 'mongodb://default' }), 'mongodb://explicit');
  assert.equal(resolveMongoUri(undefined, { MONGO_URI: 'mongodb://default' }), 'mongodb://default');
});
