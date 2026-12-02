const mongoose = require('mongoose');
const StoreSettings = require('../models/StoreSettings');

const CACHE_TTL_MS = 10_000;
const LOCAL_ORIGINS = ['http://localhost:3000', 'http://localhost:5000'];

let storefrontOrigin = '';
let loadedAt = 0;
let generation = 0;
let loading;

const normalizeOrigin = (value) => {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    const isLocalHttp = process.env.NODE_ENV !== 'production' && url.protocol === 'http:'
      && ['localhost', '127.0.0.1'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !isLocalHttp) || url.username || url.password) return '';
    return url.origin;
  } catch {
    return '';
  }
};

const loadStorefrontOrigin = async ({ force = false } = {}) => {
  if (!force && loadedAt && Date.now() - loadedAt < CACHE_TTL_MS) return storefrontOrigin;
  if (mongoose.connection.readyState !== 1) return storefrontOrigin;
  if (loading) return loading;

  const requestGeneration = generation;
  loading = StoreSettings.findOne({ key: 'storefront' })
    .select('branding.siteUrl')
    .lean()
    .then((settings) => {
      if (requestGeneration === generation) {
        storefrontOrigin = normalizeOrigin(settings?.branding?.siteUrl);
        loadedAt = Date.now();
      }
      return storefrontOrigin;
    })
    .catch(() => {
      if (requestGeneration === generation) loadedAt = Date.now();
      return storefrontOrigin;
    })
    .finally(() => {
      loading = null;
    });

  return loading;
};

const setStorefrontOrigin = (value) => {
  generation += 1;
  storefrontOrigin = normalizeOrigin(value);
  loadedAt = Date.now();
};

const getStorefrontOrigin = async () => (
  await loadStorefrontOrigin()
  || normalizeOrigin(process.env.FRONTEND_URL)
  || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000')
);

const getBackendOrigin = async () => {
  const storefrontOrigin = await getStorefrontOrigin();
  if (storefrontOrigin) {
    const storefront = new URL(storefrontOrigin);
    if (['localhost', '127.0.0.1'].includes(storefront.hostname)) {
      return normalizeOrigin(process.env.BACKEND_URL) || `http://localhost:${process.env.PORT || 5000}`;
    }
    return `${storefront.protocol}//backend.${storefront.hostname.replace(/^www\./i, '')}`;
  }
  return normalizeOrigin(process.env.BACKEND_URL);
};

const getAllowedBrowserOrigins = async () => {
  const configuredOrigin = await loadStorefrontOrigin();
  const fallbackOrigin = configuredOrigin ? '' : normalizeOrigin(process.env.FRONTEND_URL);
  const storefrontOrigin = configuredOrigin || fallbackOrigin;
  const storefrontOrigins = storefrontOrigin ? [storefrontOrigin] : [];
  if (storefrontOrigin) {
    const storefront = new URL(storefrontOrigin);
    storefront.hostname = storefront.hostname.startsWith('www.')
      ? storefront.hostname.slice(4)
      : `www.${storefront.hostname}`;
    storefrontOrigins.push(storefront.origin);
  }
  const localOrigins = process.env.NODE_ENV === 'production' ? [] : LOCAL_ORIGINS;
  return [...new Set([...localOrigins, ...storefrontOrigins])];
};

module.exports = {
  getAllowedBrowserOrigins,
  getBackendOrigin,
  getStorefrontOrigin,
  loadStorefrontOrigin,
  setStorefrontOrigin,
};
