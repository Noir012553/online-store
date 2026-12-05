const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getCapability, getProvider, listProviders } = require('../services/providerCatalogRegistry');

test('provider registry exposes unique metadata for every provider', () => {
  const providers = listProviders();
  const codes = providers.map((provider) => provider.code);

  assert.equal(new Set(codes).size, codes.length);
  assert.ok(providers.length > 0);
  assert.ok(providers.every((provider) => typeof provider.hasConfigurationSchema === 'boolean'));
});

test('provider lookup returns schema metadata and dynamically registered capabilities', () => {
  const vercel = getProvider('vercel');
  assert.equal(vercel.category, 'deploy');
  assert.equal(getCapability('vercel').capability, 'control-plane');
  assert.equal(getCapability('render').capability, 'control-plane');
  assert.equal(vercel.configurationSchema[0].key, 'VERCEL_ACCESS_TOKEN');
  assert.equal(vercel.setupGuide.label, 'Vercel REST API');
  assert.equal(getProvider('not-registered'), undefined);
  assert.equal(getCapability('not-registered').capability, 'not-implemented');
  assert.equal(listProviders().find((provider) => provider.code === 'vercel').capability, 'control-plane');
});
