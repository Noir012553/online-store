const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getProvider, listProviders } = require('../services/providerCatalogRegistry');

test('provider registry exposes unique metadata for every provider', () => {
  const providers = listProviders();
  const codes = providers.map((provider) => provider.code);

  assert.equal(new Set(codes).size, codes.length);
  assert.ok(providers.length > 0);
  assert.ok(providers.every((provider) => typeof provider.hasConfigurationSchema === 'boolean'));
});

test('provider lookup returns capability and schema metadata', () => {
  const vercel = getProvider('vercel');
  assert.equal(vercel.category, 'deploy');
  assert.equal(vercel.adapter, 'not-implemented');
  assert.equal(vercel.configurationSchema[0].key, 'VERCEL_ACCESS_TOKEN');
  assert.equal(vercel.setupGuide.label, 'Vercel REST API');
  assert.equal(getProvider('not-registered'), undefined);
});
