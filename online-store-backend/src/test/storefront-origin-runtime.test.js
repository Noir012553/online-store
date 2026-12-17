const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const expressRequest = require('supertest');
const mongoose = require('mongoose');
const StoreSettings = require('../models/StoreSettings');
const StoreSettingsAudit = require('../models/StoreSettingsAudit');
const { updateAdminSettings } = require('../controllers/storeSettingsController');
const { app } = require('../app');
const {
  getAllowedBrowserOrigins,
  getBackendOrigin,
  loadStorefrontOrigin,
  setStorefrontOrigin,
} = require('../services/storefrontOriginService');

let settings;
let originalEnv;
let originalReadyState;
const originalFindOne = StoreSettings.findOne;
const originalFindOneAndUpdate = StoreSettings.findOneAndUpdate;
const originalAuditCreate = StoreSettingsAudit.create;

const createSettingsQuery = (value = settings) => {
  const query = {
    select() { return this; },
    lean: async () => value,
  };
  return query;
};

test.beforeEach(() => {
  originalEnv = {
    FRONTEND_URL: process.env.FRONTEND_URL,
    BACKEND_URL: process.env.BACKEND_URL,
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
    BUILDER_PREVIEW_ORIGIN_SUFFIXES: process.env.BUILDER_PREVIEW_ORIGIN_SUFFIXES,
    ADDITIONAL_BROWSER_ORIGINS: process.env.ADDITIONAL_BROWSER_ORIGINS,
  };
  originalReadyState = mongoose.connection.readyState;
  mongoose.connection.readyState = 1;
  process.env.NODE_ENV = 'production';
  process.env.FRONTEND_URL = 'https://old-store.example.test';
  process.env.BACKEND_URL = 'https://api.example.test';
  process.env.ADDITIONAL_BROWSER_ORIGINS = '';
  process.env.BUILDER_PREVIEW_ORIGIN_SUFFIXES = '';
  settings = { branding: { siteUrl: 'https://new-store.example.test' } };
  StoreSettings.findOne = () => createSettingsQuery();
  setStorefrontOrigin('');
});

test.afterEach(() => {
  StoreSettings.findOne = originalFindOne;
  StoreSettings.findOneAndUpdate = originalFindOneAndUpdate;
  StoreSettingsAudit.create = originalAuditCreate;
  mongoose.connection.readyState = originalReadyState;
  setStorefrontOrigin('');
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('configured backend origin is used while the storefront origin controls browser access', async () => {
  await loadStorefrontOrigin({ force: true });
  const origins = await getAllowedBrowserOrigins();
  assert.ok(origins.includes('https://new-store.example.test'));
  assert.ok(origins.includes('https://www.new-store.example.test'));
  assert.ok(!origins.includes('https://old-store.example.test'));
  assert.equal(await getBackendOrigin(), 'https://api.example.test');
});

test('additional browser origins are exact origins and are normalized', async () => {
  process.env.ADDITIONAL_BROWSER_ORIGINS = 'https://preview.example.test/path, not-a-url, https://another-preview.example.test';
  await loadStorefrontOrigin({ force: true });
  const origins = await getAllowedBrowserOrigins();
  assert.ok(origins.includes('https://preview.example.test'));
  assert.ok(origins.includes('https://another-preview.example.test'));
  assert.ok(!origins.includes('https://preview.example.test.attacker.test'));
  assert.ok(!origins.includes('not-a-url'));
});

test('configured backend origin remains stable when the storefront domain changes', async () => {
  setStorefrontOrigin('https://www.changed-store.example.test');
  assert.equal(await getBackendOrigin(), 'https://api.example.test');
  setStorefrontOrigin('https://another-store.example.test');
  assert.equal(await getBackendOrigin(), 'https://api.example.test');
});

test('backend origin uses configured or local fallback when the storefront is local', async () => {
  process.env.NODE_ENV = 'development';
  setStorefrontOrigin('http://localhost:3000');
  assert.equal(await getBackendOrigin(), 'https://api.example.test');
  delete process.env.BACKEND_URL;
  process.env.PORT = '5100';
  assert.equal(await getBackendOrigin(), 'http://localhost:5100');
});

test('backend origin uses valid fallbacks when the storefront is missing or invalid', async () => {
  settings.branding.siteUrl = 'http://untrusted.example.test';
  await loadStorefrontOrigin({ force: true });
  assert.equal(await getBackendOrigin(), 'https://api.example.test');
  delete process.env.BACKEND_URL;
  assert.equal(await getBackendOrigin(), 'https://backend.old-store.example.test');
  delete process.env.FRONTEND_URL;
  assert.equal(await getBackendOrigin(), '');
});

test('empty or invalid stored origins fall back to the configured frontend origin', async () => {
  settings.branding.siteUrl = '';
  await loadStorefrontOrigin({ force: true });
  assert.ok((await getAllowedBrowserOrigins()).includes('https://old-store.example.test'));

  settings.branding.siteUrl = 'http://untrusted.example.test';
  await loadStorefrontOrigin({ force: true });
  assert.ok((await getAllowedBrowserOrigins()).includes('https://old-store.example.test'));
});

test('admin setting updates refresh the allowed storefront origin immediately', async () => {
  const current = {
    key: 'storefront',
    version: 1,
    branding: { siteUrl: 'https://old-store.example.test' },
    maintenance: {},
  };
  const updated = {
    ...current,
    version: 2,
    branding: { siteUrl: 'https://new-store.example.test' },
  };
  StoreSettings.findOne = () => createSettingsQuery(current);
  StoreSettings.findOneAndUpdate = (_filter, update) => {
    if (update.$setOnInsert) return { lean: async () => current };
    return Promise.resolve(updated);
  };
  StoreSettingsAudit.create = async () => ({});
  const settingsApp = express();
  settingsApp.use(express.json());
  settingsApp.put('/settings', (req, res, next) => {
    req.user = { _id: new mongoose.Types.ObjectId(), name: 'Admin' };
    updateAdminSettings(req, res, next);
  });

  await expressRequest(settingsApp)
    .put('/settings')
    .send({ branding: { siteUrl: 'https://new-store.example.test' } })
    .expect(200);

  const origins = await getAllowedBrowserOrigins();
  assert.ok(origins.includes('https://new-store.example.test'));
  assert.ok(!origins.includes('https://old-store.example.test'));
});

test('Express CORS accepts dynamic Builder preview origins by default and rejects lookalike hosts', async () => {
  const previewOrigin = 'https://43a1a91caf3049a399dc-super-puzzle-uk2c9mcm.builderio.dev';
  const allowed = await expressRequest(app)
    .get('/')
    .set('Origin', previewOrigin)
    .expect(200);
  assert.equal(allowed.headers['access-control-allow-origin'], previewOrigin);

  const rejected = await expressRequest(app)
    .get('/')
    .set('Origin', 'https://preview.builderio.dev.attacker.test');
  assert.notEqual(rejected.headers['access-control-allow-origin'], 'https://preview.builderio.dev.attacker.test');

  const insecure = await expressRequest(app)
    .get('/')
    .set('Origin', 'http://preview.builderio.dev');
  assert.notEqual(insecure.headers['access-control-allow-origin'], 'http://preview.builderio.dev');
});

test('Express CORS accepts explicitly configured additional Builder preview suffixes', async () => {
  process.env.BUILDER_PREVIEW_ORIGIN_SUFFIXES = '.builder-preview.example.test';
  const allowed = await expressRequest(app)
    .get('/')
    .set('Origin', 'https://dynamic.builder-preview.example.test')
    .expect(200);
  assert.equal(allowed.headers['access-control-allow-origin'], 'https://dynamic.builder-preview.example.test');
});

test('Express CORS rejection on auth requests returns a diagnostic request ID', async () => {
  const rejected = await expressRequest(app)
    .post('/api/users/logout')
    .set('Origin', 'https://unlisted.example.test')
    .expect(500);

  assert.match(rejected.body.requestId, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
  assert.equal(rejected.headers['x-request-id'], rejected.body.requestId);
});

test('Express CORS accepts the runtime storefront and rejects the stale environment origin', async () => {
  setStorefrontOrigin('https://new-store.example.test');
  const allowed = await expressRequest(app)
    .get('/')
    .set('Origin', 'https://new-store.example.test')
    .expect(200);
  assert.equal(allowed.headers['access-control-allow-origin'], 'https://new-store.example.test');

  const rejected = await expressRequest(app)
    .get('/')
    .set('Origin', 'https://old-store.example.test');
  assert.notEqual(rejected.headers['access-control-allow-origin'], 'https://old-store.example.test');
});
