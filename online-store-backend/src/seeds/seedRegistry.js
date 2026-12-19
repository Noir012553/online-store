/**
 * Seed Registry - Khai báo tất cả seeders theo module
 * Cho phép seed/test từng phần hoặc toàn bộ
 * 
 * Cách dùng:
 * npm run seed -- --list                     # Liệt kê tất cả modules
 * npm run seed -- --modules=languages,users  # Seed languages + users
 * npm run seed                               # Cào dữ liệu trước, rồi seed nền và import Product
 * npm run seed:post-products                 # Seed dữ liệu phụ thuộc sau khi import Product
 */

const { CLI_SYMBOLS } = require('../utils/cliSymbols');

// Khai báo thông tin và phụ thuộc của từng module seed.
const SEED_MODULES = {
  // LAYER 1: Nhóm module i18n; thứ tự chạy phụ thuộc vào SEED_PHASES và depends.
  languages: {
    name: `System Languages (${require('../config/languageInventory').getActiveLangCodes().join(', ')})`,
    layer: 1,
    depends: ['currencies'],
    seeder: require('./languageSeeder'),
    importance: 'CRITICAL', // CRITICAL|HIGH|MEDIUM|LOW
  },
  translations: {
    name: 'Static Translations (JSON -> DB)',
    layer: 1,
    depends: ['languages'],
    seeder: require('./translationSeeder'),
    importance: 'CRITICAL',
  },
  brandTranslations: {
    name: 'Brand Translations (products namespace)',
    layer: 1,
    depends: ['translations'],
    seeder: require('./brandTranslationsSeeder'),
    importance: 'HIGH',
  },
  specKeyCache: {
    name: 'Spec Key Label Cache (Static Seed)',
    layer: 1,
    depends: ['languages'],
    seeder: require('./specKeyCacheSeeder'),
    importance: 'HIGH',
  },
  exchangeRateHistory: {
    name: 'Exchange Rate History (Demo Data)',
    layer: 1,
    depends: ['currencies'],
    seeder: require('./exchangeRateHistorySeeder'),
    importance: 'MEDIUM',
  },
  bannerSlotLabels: {
    name: 'Banner Slot Labels i18n (Rule #1: Static UI)',
    layer: 1,
    depends: ['languages'],
    seeder: require('./bannerSlotLabelsSeeder'),
    importance: 'CRITICAL',
  },
  testimonialLabels: {
    name: 'Testimonial Labels i18n (Rule #1: Static UI)',
    layer: 1,
    depends: ['languages'],
    seeder: require('./testimonialLabelsSeeder'),
    importance: 'CRITICAL',
  },

  // LAYER 2: Nhóm thực thể cốt lõi.
  users: {
    name: 'Users (admin, user1, user2)',
    layer: 2,
    depends: [],
    seeder: require('./userSeeder'),
    importance: 'HIGH',
  },
  categories: {
    name: 'Categories (9 categories)',
    layer: 2,
    depends: [],
    seeder: require('./categorySeeder'),
    importance: 'HIGH',
  },
  brands: {
    name: 'Brands (Dell, HP, Lenovo, Asus, Acer, MSI)',
    layer: 2,
    depends: [],
    seeder: require('./brandSeeder'),
    importance: 'HIGH',
  },
  banners: {
    name: 'Homepage Banners',
    layer: 2,
    depends: [],
    seeder: require('./bannerSeeder'),
    importance: 'MEDIUM',
  },
  customers: {
    name: 'Customers (100 customers)',
    layer: 2,
    depends: [],
    seeder: require('./customerSeeder'),
    importance: 'HIGH',
  },
  aboutMedia: {
    name: 'About Media (Cloudflare R2 assets)',
    layer: 2,
    depends: [],
    seeder: require('./aboutMediaSeeder'),
    importance: 'CRITICAL',
  },
  shippingProviders: {
    name: 'Shipping Providers (GHN config)',
    layer: 2,
    depends: [],
    seeder: require('./shippingProviderSeeder'),
    importance: 'HIGH',
  },
  locations: {
    name: 'Locations (GHN sync)',
    layer: 2,
    depends: ['shippingProviders'],
    seeder: require('./locationSeeder'),
    importance: 'HIGH',
  },
  addresses: {
    name: 'Customer Addresses',
    layer: 2,
    depends: ['customers', 'locations'],
    seeder: require('./addressSeeder'),
    importance: 'MEDIUM',
  },
  inventory: {
    name: 'Product Inventory (25 units)',
    layer: 2,
    depends: [],
    seeder: require('./inventorySeeder'),
    importance: 'CRITICAL',
  },
  reviews: {
    name: 'Product Reviews and Testimonials',
    layer: 2,
    depends: [],
    seeder: require('./reviewSeeder'),
    importance: 'CRITICAL',
  },
  orders: {
    name: 'Orders (dynamic demo dataset)',
    layer: 2,
    depends: ['users', 'customers', 'currencies'],
    seeder: require('./orderSeederEnhanced'),
    importance: 'CRITICAL',
  },
  currencies: {
    name: 'Currencies (VND, USD, EUR, SEK) & Exchange Rates',
    layer: 2,
    depends: [],
    seeder: require('./currencySeeder'),
    importance: 'HIGH',
  },
  coupons: {
    name: 'Coupons (12 coupons)',
    layer: 2,
    depends: ['categories'],
    seeder: require('./couponSeeder'),
    importance: 'MEDIUM',
  },
  categoryTranslations: {
    name: 'Category Translations (i18n Cache)',
    layer: 2,
    depends: ['categories'],
    seeder: require('./categoryTranslationSeeder'),
    importance: 'HIGH',
  },
  specTranslations: {
    name: 'Spec Translations Aggregation (Cache Layer)',
    layer: 2,
    depends: [],
    seeder: require('./specTranslationSeeder'),
    importance: 'HIGH',
  },
};

const SEED_PHASES = {
  preProducts: [
    'aboutMedia',
    'currencies',
    'exchangeRateHistory',
    'languages',
    'translations',
    'brandTranslations',
    'specKeyCache',
    'bannerSlotLabels',
    'testimonialLabels',
    'users',
    'categories',
    'banners',
    'customers',
    'shippingProviders',
    'locations',
    'addresses',
    'categoryTranslations',
  ],
  postProducts: ['brands', 'inventory', 'reviews', 'orders', 'coupons', 'specTranslations'],
};

/**
 * Phân giải đệ quy các phụ thuộc của module.
 * @param {string} moduleName - Tên module cần phân giải
 * @param {Set<string>} visited - Module đã xử lý để tránh lặp vô hạn
 * @returns {string[]} Danh sách module với phụ thuộc đứng trước
 */
function resolveDependencies(moduleName, visited = new Set()) {
  if (!SEED_MODULES[moduleName]) {
    throw new Error(`Unknown module: ${moduleName}`);
  }

  if (visited.has(moduleName)) {
    return [];
  }

  visited.add(moduleName);
  const deps = SEED_MODULES[moduleName].depends || [];
  const resolved = [];

  deps.forEach(dep => {
    resolved.push(...resolveDependencies(dep, visited));
  });

  resolved.push(moduleName);
  return resolved;
}

/**
 * Phân giải danh sách module cùng các phụ thuộc.
 * @param {string[]} moduleNames - Danh sách module cần chạy
 * @returns {string[]} Danh sách module với phụ thuộc đứng trước
 */
function resolveModules(moduleNames) {
  const visited = new Set();
  const result = [];

  moduleNames.forEach(name => {
    const deps = resolveDependencies(name, visited);
    deps.forEach(dep => {
      if (!result.includes(dep)) {
        result.push(dep);
      }
    });
  });

  return result;
}

/** Liệt kê các module seed hiện có. */
function listModules() {
  console.log(`\n${CLI_SYMBOLS.list} Available Seed Modules:\n`);
  
  const layer1 = Object.entries(SEED_MODULES).filter(([_, m]) => m.layer === 1);
  const layer2 = Object.entries(SEED_MODULES).filter(([_, m]) => m.layer === 2);

  console.log(`${CLI_SYMBOLS.globe} LAYER 1 (i18n):`);
  layer1.forEach(([key, mod]) => {
    console.log(`  ${key.padEnd(25)} - ${mod.name} [${mod.importance}]`);
  });

  console.log(`\n${CLI_SYMBOLS.building} LAYER 2 (Core Entities):`);
  layer2.forEach(([key, mod]) => {
    const deps = mod.depends.length > 0 ? ` ${CLI_SYMBOLS.arrowRight} depends: ${mod.depends.join(', ')}` : '';
    console.log(`  ${key.padEnd(25)} - ${mod.name} [${mod.importance}]${deps}`);
  });

  console.log(`\n${CLI_SYMBOLS.idea} Examples:`);
  console.log('  npm run seed -- --modules=languages,translations');
  console.log('  npm run seed');
  console.log('  npm run seed:pre-products');
  console.log('  npm run seed:post-products');
  console.log();
}

module.exports = {
  SEED_MODULES,
  SEED_PHASES,
  resolveDependencies,
  resolveModules,
  listModules,
};
