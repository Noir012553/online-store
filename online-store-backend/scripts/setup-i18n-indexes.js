#!/usr/bin/env node

/**
 * Tạo các index MongoDB cần thiết cho dữ liệu đa ngôn ngữ.
 * Chạy bằng: npm run setup-i18n-indexes
 */

const mongoose = require('mongoose');
const StaticTranslation = require('../src/models/StaticTranslation');
const LiveTranslationCache = require('../src/models/LiveTranslationCache');
const Language = require('../src/models/Language');
const { CLI_SYMBOLS } = require('../src/utils/cliSymbols');

require('dotenv').config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/online-store';

async function setupIndexes() {
  try {
    console.log(`\n${CLI_SYMBOLS.location} Connecting to MongoDB...`);
    await mongoose.connect(MONGODB_URI);
    console.log(`${CLI_SYMBOLS.success} Connected to MongoDB`);

    // ============ Index cho StaticTranslation ============
    console.log(`\n${CLI_SYMBOLS.location} Setting up StaticTranslation indexes...`);
    
    // Mỗi cặp mã ngôn ngữ và namespace chỉ có một bản ghi.
    await StaticTranslation.collection.createIndex(
      { code: 1, namespace: 1 },
      { unique: true, name: 'unique_code_namespace' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: unique_code_namespace (code, namespace)`);

    await StaticTranslation.collection.createIndex(
      { isDeleted: 1 },
      { name: 'index_isDeleted' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: index_isDeleted (isDeleted)`);

    await StaticTranslation.collection.createIndex(
      { code: 1 },
      { name: 'index_code' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: index_code (code)`);

    // ============ Index cho LiveTranslationCache ============
    console.log(`\n${CLI_SYMBOLS.location} Setting up LiveTranslationCache indexes...`);

    // Ngăn lưu nhiều bản cache cùng khóa.
    await LiveTranslationCache.collection.createIndex(
      { hashKey: 1 },
      { unique: true, name: 'unique_hashKey' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: unique_hashKey (hashKey)`);

    await LiveTranslationCache.collection.createIndex(
      { entityId: 1, targetLang: 1, entityType: 1 },
      { name: 'index_entity_lang_type' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: index_entity_lang_type (entityId, targetLang, entityType)`);

    await LiveTranslationCache.collection.createIndex(
      { status: 1, targetLang: 1 },
      { name: 'index_status_lang' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: index_status_lang (status, targetLang)`);

    // MongoDB kiểm tra TTL theo chu kỳ nên bản ghi hết hạn không bị xóa ngay lập tức.
    const TTL_SECONDS = 30 * 24 * 60 * 60;
    await LiveTranslationCache.collection.createIndex(
      { createdAt: 1 },
      { 
        expireAfterSeconds: TTL_SECONDS,
        name: 'ttl_createdAt_30days'
      }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: ttl_createdAt_30days (createdAt) - auto-delete after ${TTL_SECONDS}s`);

    // ============ Index cho Language ============
    console.log(`\n${CLI_SYMBOLS.location} Setting up Language indexes...`);

    await Language.collection.createIndex(
      { code: 1 },
      { unique: true, name: 'unique_code' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: unique_code (code)`);

    await Language.collection.createIndex(
      { isReady: 1 },
      { name: 'index_isReady' }
    );
    console.log(`  ${CLI_SYMBOLS.check} Index: index_isReady (isReady)`);

    // ============ Summary ============
    console.log(`\n${CLI_SYMBOLS.success} All indexes created successfully!\n`);
    console.log(`${CLI_SYMBOLS.chart} Index Summary:`);
    console.log('  StaticTranslation:       3 indexes');
    console.log('  LiveTranslationCache:    4 indexes (including TTL)');
    console.log('  Language:                2 indexes');
    console.log(`  ${CLI_SYMBOLS.lightDivider.repeat(33)}`);
    console.log('  Total:                   9 indexes\n');

    console.log(`${CLI_SYMBOLS.progress} Production i18n setup is ready!`);
    console.log(`${CLI_SYMBOLS.idea} Next steps:`);
    console.log('   1. Verify indexes: db.collection.getIndexes()');
    console.log('   2. Create a language: POST /api/languages');
    console.log('   3. Monitor progress: GET /api/languages/:code/setup-status');
    console.log('   4. Check Admin Dashboard: /admin/languagesConfig\n');

    process.exit(0);
  } catch (error) {
    console.error(`\n${CLI_SYMBOLS.error} Error setting up indexes:`);
    console.error(error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}


async function verifyIndexes() {
  try {
    console.log(`\n${CLI_SYMBOLS.list} Verifying existing indexes...\n`);

    const staticTranslationIndexes = await StaticTranslation.collection.getIndexes();
    console.log('StaticTranslation indexes:');
    for (const [name, spec] of Object.entries(staticTranslationIndexes)) {
      console.log(`  - ${name}:`, spec.key);
    }

    const liveTranslationIndexes = await LiveTranslationCache.collection.getIndexes();
    console.log('\nLiveTranslationCache indexes:');
    for (const [name, spec] of Object.entries(liveTranslationIndexes)) {
      console.log(`  - ${name}:`, spec.key);
      if (spec.expireAfterSeconds) {
        console.log(`    (TTL: ${spec.expireAfterSeconds}s)`);
      }
    }

    const languageIndexes = await Language.collection.getIndexes();
    console.log('\nLanguage indexes:');
    for (const [name, spec] of Object.entries(languageIndexes)) {
      console.log(`  - ${name}:`, spec.key);
    }
  } catch (error) {
    console.error('Error verifying indexes:', error.message);
  }
}

if (require.main === module) {
  setupIndexes().then(() => verifyIndexes());
}

module.exports = { setupIndexes };
