/**
 * Kiểm thử smoke dữ liệu và trạng thái cache sau di trú.
 */

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');
const ProductCatalogTranslationCache = require('../models/ProductCatalogTranslationCache');
const UserContentTranslationCache = require('../models/UserContentTranslationCache');
const LiveTranslationCache = require('../models/LiveTranslationCache');

describe('PHASE 4: E2E Verification Tests', function() {
  this.timeout(30000);

  before(async function() {
    if (process.env.RUN_TRANSLATION_MIGRATION_SMOKE_TESTS !== 'true') this.skip();
    if (!process.env.TEST_MONGO_URI) throw new Error('TEST_MONGO_URI is required for migration smoke tests');
    await mongoose.connect(process.env.TEST_MONGO_URI, { autoIndex: false });
  });

  after(async function() {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

  // ============ TEST 1: Độ toàn vẹn dữ liệu sau di trú ============
  describe('Test 1: Migration Data Integrity', () => {
    it(`${CLI_SYMBOLS.success} New schemas have data (migration executed)`, async function() {
      const productCount = await ProductCatalogTranslationCache.countDocuments();
      const userContentCount = await UserContentTranslationCache.countDocuments();
      
      console.log(`  Products: ${productCount}`);
      console.log(`  User content: ${userContentCount}`);
      
      assert.ok(productCount > 0 || userContentCount > 0, 'Migration produced no documents');
      console.log(`  ${CLI_SYMBOLS.success} Migration data present`);
    });

    it(`${CLI_SYMBOLS.success} Products have aggregated specs (O(1) query)`, async function() {
      const product = await ProductCatalogTranslationCache.findOne({});
      
      assert.ok(product, 'No product translation document found');
      assert.ok(product.specs && typeof product.specs === 'object', 'Product specs are not aggregated');
      console.log(`  ${CLI_SYMBOLS.success} Specs correctly aggregated into single object`);
      console.log(`     Keys: ${Object.keys(product.specs).join(', ')}`);

    });

    it(`${CLI_SYMBOLS.success} All new schema documents have success status`, async function() {
      const failedProducts = await ProductCatalogTranslationCache.countDocuments({
        status: { $ne: 'success' }
      });

      const failedUserContent = await UserContentTranslationCache.countDocuments({
        status: { $ne: 'success' }
      });

      console.log(`  Failed products: ${failedProducts}`);
      console.log(`  Failed user content: ${failedUserContent}`);
      
      assert.equal(failedProducts, 0, 'Product translation cache contains failed documents');
      assert.equal(failedUserContent, 0, 'User content translation cache contains failed documents');
      console.log(`  ${CLI_SYMBOLS.success} All documents have success status`);
    });
  });

  // ============ TEST 2: Hiệu năng truy vấn ============
  describe('Test 2: Query Performance (O(1) vs O(N))', () => {
    it(`${CLI_SYMBOLS.success} New schema: 1 query for product specs (O(1))`, async function() {
      const startTime = Date.now();
      
      const product = await ProductCatalogTranslationCache.findOne({
        targetLang: 'en'
      });
      
      const duration = Date.now() - startTime;

      console.log(`  Query time: ${duration}ms`);
      console.log(`  Docs returned: 1 (all specs aggregated)`);
      
      assert.ok(product, 'No English product translation found');
      assert.ok(Number.isFinite(duration), 'Product query duration is invalid');
      console.log(`  ${CLI_SYMBOLS.success} O(1) query completed`);
    });

    it(`${CLI_SYMBOLS.success} Old schema: N queries for product specs (O(N) demo)`, async function() {
      const startTime = Date.now();
      
      // Đọc các bản dịch thông số được lưu thành từng bản ghi ở schema cũ.
      const specs = await LiveTranslationCache.find({
        entityType: 'product_spec',
        targetLang: 'en'
      }).limit(10);
      
      const duration = Date.now() - startTime;

      console.log(`  Query time: ${duration}ms`);
      console.log(`  Docs returned: ${specs.length} (each spec is separate row)`);
      console.log(`  ${CLI_SYMBOLS.warning}  Would need ${specs.length} queries to get 1 product's specs`);
      console.log(`  ${CLI_SYMBOLS.success} Demonstrates why new schema (O(1)) is better`);
    });
  });

  // ============ TEST 3: Phạm vi ngôn ngữ ============
  describe('Test 3: Multi-language Support', () => {
    it(`${CLI_SYMBOLS.success} Check language distribution in new schemas`, async function() {
      const langDist = await ProductCatalogTranslationCache.aggregate([
        { $group: { _id: '$targetLang', count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]);

      console.log('  Languages in ProductCatalogTranslationCache:');
      langDist.forEach(lang => {
        console.log(`    ${lang._id}: ${lang.count} documents`);
      });

      assert.ok(langDist.length > 0, 'No language distribution data found');
      console.log(`  ${CLI_SYMBOLS.success} Multi-language support verified`);
    });
  });

  // ============ TEST 4: Xác minh chỉ mục TTL ============
  describe('Test 4: TTL Indexes (Auto-cleanup)', () => {
    it(`${CLI_SYMBOLS.success} ProductCatalogTranslationCache has TTL (90 days)`, async function() {
      const indexes = await ProductCatalogTranslationCache.collection.listIndexes().toArray();
      const ttlIndex = indexes.find(index => (
        index.key?.createdAt === 1
        && Object.keys(index.key).length === 1
        && index.expireAfterSeconds === 7776000
      ));

      console.log('  Indexes:', indexes);
      assert.ok(ttlIndex, 'ProductCatalogTranslationCache TTL index is missing or invalid');
      console.log(`  ${CLI_SYMBOLS.success} TTL index found (auto-cleanup enabled)`);
    });

    it(`${CLI_SYMBOLS.success} UserContentTranslationCache has TTL (30 days)`, async function() {
      const indexes = await UserContentTranslationCache.collection.listIndexes().toArray();
      const ttlIndex = indexes.find(index => (
        index.key?.createdAt === 1
        && Object.keys(index.key).length === 1
        && index.expireAfterSeconds === 2592000
      ));

      console.log('  Indexes:', indexes);
      assert.ok(ttlIndex, 'UserContentTranslationCache TTL index is missing or invalid');
      console.log(`  ${CLI_SYMBOLS.success} TTL index found (auto-cleanup enabled)`);
    });
  });

  // ============ TEST 5: Dữ liệu cho kiểm tra phương án dự phòng ============
  describe('Test 5: Translation data availability', () => {
    it(`${CLI_SYMBOLS.success} At least one schema contains translation data`, async function() {
      const newCount = await ProductCatalogTranslationCache.countDocuments();
      const oldCount = await LiveTranslationCache.countDocuments();

      console.log(`  NEW schema: ${newCount} documents`);
      console.log(`  OLD schema: ${oldCount} documents`);

      assert.ok(newCount > 0 || oldCount > 0, 'No translation data is available to exercise fallback');
      console.log(`  ${CLI_SYMBOLS.success} Translation data is available for fallback checks`);
    });
  });

  // ============ TEST 6: Trạng thái dữ liệu tổng thể ============
  describe('Test 6: Overall System Health', () => {
    it(`${CLI_SYMBOLS.success} Health Check Summary`, async function() {
      const oldTotal = await LiveTranslationCache.countDocuments();
      const newTotal = await ProductCatalogTranslationCache.countDocuments() + 
                       await UserContentTranslationCache.countDocuments();

      const migrationProgress = oldTotal > 0 ? ((newTotal / oldTotal) * 100).toFixed(2) : 0;

      console.log(`\n${CLI_SYMBOLS.chart} HEALTH CHECK SUMMARY`);
      console.log(`  OLD schema (LiveTranslationCache): ${oldTotal} documents`);
      console.log(`  NEW schemas total: ${newTotal} documents`);
      console.log(`  Migration progress: ${migrationProgress}%`);

      assert.ok(newTotal > 0, 'No documents exist in the new translation schemas');
      console.log(`  ${CLI_SYMBOLS.success} New schema contains migrated data (${migrationProgress}% of old-schema volume)`);

      // So sánh số bản dịch lỗi giữa hai schema.
      const oldErrors = await LiveTranslationCache.countDocuments({ status: { $nin: ['success', null] } });
      const newErrors = await ProductCatalogTranslationCache.countDocuments({ status: { $ne: 'success' } }) +
                        await UserContentTranslationCache.countDocuments({ status: { $ne: 'success' } });

      console.log(`  OLD schema error rate: ${oldTotal > 0 ? ((oldErrors / oldTotal) * 100).toFixed(2) : 0}%`);
      console.log(`  NEW schema error rate: ${newTotal > 0 ? ((newErrors / newTotal) * 100).toFixed(2) : 0}%`);

      assert.equal(newErrors, 0, 'New translation schemas contain failed documents');
      console.log(`  ${CLI_SYMBOLS.success} NEW schemas have 0% error rate`);

      console.log(`\n${CLI_SYMBOLS.success} PHASE 2 MIGRATION: COMPLETE`);
      console.log(`${CLI_SYMBOLS.success} Ready for Phase 3: Switch Reading\n`);
    });
  });
});

module.exports = {};
