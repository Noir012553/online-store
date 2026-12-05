const fs = require('node:fs');
const path = require('node:path');

const PROVIDER_DIRECTORY = path.join(__dirname, 'providerCatalogProviders');
const ADAPTER_DIRECTORY = path.join(__dirname, 'providerCatalogAdapters');
const VALID_CATEGORIES = new Set(['email', 'payment', 'shipping', 'deploy', 'storage', 'ai']);
const files = fs.readdirSync(PROVIDER_DIRECTORY).filter((file) => file.endsWith('.js')).sort();
const adapterFiles = fs.readdirSync(ADAPTER_DIRECTORY).filter((file) => file.endsWith('.js')).sort();
const providers = files.flatMap((file) => {
  const manifest = require(path.join(PROVIDER_DIRECTORY, file));
  if (!Array.isArray(manifest)) throw new Error(`Invalid provider catalog manifest: ${file}`);
  return manifest;
});
const adapterRegistrations = adapterFiles.flatMap((file) => {
  const registrations = require(path.join(ADAPTER_DIRECTORY, file));
  if (!Array.isArray(registrations)) throw new Error(`Invalid provider adapter registration: ${file}`);
  return registrations;
});
const providersByCode = new Map();
const capabilitiesByCode = new Map();
const CONFIG_FIELD_TYPES = new Set(['text', 'secret', 'select', 'url']);

for (const provider of providers) {
  const schema = provider?.configurationSchema;
  const invalidSchema = schema !== undefined && (!Array.isArray(schema) || !schema.length || schema.some((field) => (
    !field || typeof field.key !== 'string' || typeof field.label !== 'string'
    || !CONFIG_FIELD_TYPES.has(field.type) || (field.required !== undefined && typeof field.required !== 'boolean')
    || (field.type === 'select' && (!Array.isArray(field.options) || field.options.some((option) => typeof option !== 'string')))
  )));
  const guide = provider?.setupGuide;
  const invalidGuide = guide !== undefined && (!guide || typeof guide.label !== 'string' || typeof guide.note !== 'string' || typeof guide.url !== 'string' || !guide.url.startsWith('https://'));

  if (!provider || typeof provider.code !== 'string' || !/^[a-z0-9_]+$/.test(provider.code)
    || !VALID_CATEGORIES.has(provider.category) || typeof provider.name !== 'string'
    || invalidSchema || invalidGuide || providersByCode.has(provider.code)) {
    throw new Error(`Invalid or duplicate provider catalog metadata: ${provider?.code || 'unknown'}`);
  }
  providersByCode.set(provider.code, Object.freeze({ ...provider }));
}

for (const registration of adapterRegistrations) {
  if (!registration || typeof registration.providerCode !== 'string' || !providersByCode.has(registration.providerCode)
    || typeof registration.capability !== 'string' || typeof registration.note !== 'string'
    || capabilitiesByCode.has(registration.providerCode)) {
    throw new Error(`Invalid or duplicate provider adapter registration: ${registration?.providerCode || 'unknown'}`);
  }
  capabilitiesByCode.set(registration.providerCode, Object.freeze({ ...registration }));
}

const getCapability = (code) => {
  const registration = capabilitiesByCode.get(code);
  return registration
    ? { capability: registration.capability, note: registration.note }
    : { capability: 'not-implemented', note: 'Chưa có adapter được đăng ký.' };
};
const listProviders = () => [...providersByCode.values()].map(({ configurationSchema, ...provider }) => ({
  ...provider,
  ...getCapability(provider.code),
  hasConfigurationSchema: Boolean(configurationSchema?.length),
}));
const getProvider = (code) => providersByCode.get(code);

module.exports = { listProviders, getCapability, getProvider };
