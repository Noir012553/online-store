#!/usr/bin/env node

/**
 * Kiểm thử luồng thêm ngôn ngữ mới và dịch tự động.
 * Cách chạy: node languages-flow.test.js
 */

require('dotenv').config();
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Language = require('../models/Language');
const LiveTranslationCache = require('../models/LiveTranslationCache');
const Product = require('../models/Product');

const { mongoUri: MONGO_URI } = require('./test-config');
const { getActiveLangCodes, getDefaultLanguage } = require('../config/languageInventory');

async function testLanguagesFlow() {
  try {
    await mongoose.connect(MONGO_URI);

    const existingLanguages = await Language.find();

    const defaultLang = await Language.findOne({ isSystemDefault: true });
    assert.equal(defaultLang?.code, getDefaultLanguage().code);

    const totalProducts = await Product.countDocuments({ isDeleted: false });
    assert.ok(totalProducts > 0, 'No active products are available');

    const cacheStats = await LiveTranslationCache.aggregate([
      {
        $group: {
          _id: '$targetLang',
          count: { $sum: 1 },
        },
      },
      {
        $sort: { count: -1 },
      },
    ]);

    const activeLangs = getActiveLangCodes();
    const existingLanguageCodes = new Set(existingLanguages.map(({ code }) => code));
    const missingLanguages = activeLangs.filter((code) => !existingLanguageCodes.has(code));
    assert.deepEqual(missingLanguages, [], `Missing active languages: ${missingLanguages.join(', ')}`);

    const unsupportedCacheLanguages = cacheStats
      .map(({ _id: code }) => code)
      .filter((code) => !activeLangs.includes(code));
    assert.deepEqual(
      unsupportedCacheLanguages,
      [],
      `Translation cache contains unsupported languages: ${unsupportedCacheLanguages.join(', ')}`
    );


  } catch (error) {
    console.error(`[LanguageFlowTest] ${error.message}`);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

testLanguagesFlow();
