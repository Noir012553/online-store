const assert = require('node:assert/strict');
const test = require('node:test');
const expressRequest = require('supertest');
const mongoose = require('mongoose');
const StoreSettings = require('../models/StoreSettings');
const { app } = require('../app');
const {
  getAllowedBrowserOrigins,
  loadStorefrontOrigin,
  setStorefrontOrigin,
} = require('../services/storefrontOriginService');

let settings;
let originalEnv;
let originalReadyState;
const originalFindOne = StoreSettings.findOne;

const createSettingsQuery = () => {
  const query = {
    select() { return this; },
    lean: async () => settings,
  };
  return query;
};

test.beforeEach(() => {
  originalEnv = {
    FRONTEND_URL: process.env.FRONTEND_URL,
    NODE_ENV: process.env.NODE_ENV,
  };
  originalReadyState = mongoose.connection.readyState;
  mongoose.connection.readyState = 1;
  process.env.NODE_ENV = 'production';
  process.env.FRONTEND_URL = 'https://old-store.example.test';
  settings = { branding: { siteUrl: 'https://new-store.example.test' } };
  StoreSettings.findOne = () => createSettingsQuery();
  setStorefrontOrigin('');
});

test.afterEach(() => {
  StoreSettings.findOne = originalFindOne;
  mongoose.connection.readyState = originalReadyState;
  setStorefrontOrigin('');
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('configured storefront origin replaces the frontend environment fallback', async () => {
  await loadStorefrontOrigin({ force: true });
  const origins = await getAllowedBrowserOrigins();
  assert.ok(origins.includes('https://new-store.example.test'));
  assert.ok(!origins.includes('https://old-store.example.test'));
});

test('empty or invalid stored origins fall back to the configured frontend origin', async () => {
  settings.branding.siteUrl = '';
  await loadStorefrontOrigin({ force: true });
  assert.ok((await getAllowedBrowserOrigins()).includes('https://old-store.example.test'));

  settings.branding.siteUrl = 'http://untrusted.example.test';
  await loadStorefrontOrigin({ force: true });
  assert.ok((await getAllowedBrowserOrigins()).includes('https://old-store.example.test'));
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
