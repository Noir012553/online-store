/**
 * Translation Helper - Nguồn dữ liệu chuẩn duy nhất (SSOT)
 * Mục đích: áp dụng bản dịch từ bảng cache lên dữ liệu gốc.
 * Theo QUY TẮC #2 (dữ liệu động), dữ liệu từ DB phải được dịch trước khi trả về Client.
 * Cách dùng:
 * 1. Áp dụng hàng loạt: overlayTranslationBatch(entities, 'product', lang)
 * 2. Áp dụng cho một mục: overlayTranslation(entity, 'brand', lang)
 * 3. Tùy chỉnh: applyTranslationCache({ data, type, lang, cacheFields })
 */

const Product = require('../models/Product');
const ProductCatalogTranslationCache = require('../models/ProductCatalogTranslationCache');
const LiveTranslationCache = require('../models/LiveTranslationCache');
const BrandCatalogTranslationCache = require('../models/BrandCatalogTranslationCache');
const UserContentTranslationCache = require('../models/UserContentTranslationCache');
const CouponTranslationCache = require('../models/CouponTranslationCache');
const OrderTranslationCache = require('../models/OrderTranslationCache');
const BannerTranslationCache = require('../models/BannerTranslationCache');
const TestimonialTranslationCache = require('../models/TestimonialTranslationCache');
const { withTimeout } = require('../utils/mongooseUtils');
const { getActiveLangCodes, SUPPORTED_LANGUAGES } = require('../config/languageInventory');
const { normalizeSpecFieldName } = require('../utils/specNormalizer');
const specKeyTranslations = require('../data/specKeyTranslations.json');
const { getCanonicalSpecKey, getSpecKeyLabels, registerUnknownSpecKeys } = require('./specKeyTranslationService');
const { getProductTranslationSourceHash } = require('../utils/productTranslationFingerprint');
const { syncProductLocalizedSlugs } = require('./productLocalizedSlugService');
const {
  containsNoInputTranslationResponse,
  restoreNoInputTranslationResponses,
} = require('../utils/translationResponseGuard');

/**
 * Ánh xạ loại entity sang model cache (hỗ trợ từ 8 loại entity trở lên).
 */
const CACHE_MODELS = {
  product: ProductCatalogTranslationCache,
  brand: BrandCatalogTranslationCache,
  userContent: UserContentTranslationCache,
  coupon: CouponTranslationCache,
  order: OrderTranslationCache,
  banner: BannerTranslationCache,
  testimonial: TestimonialTranslationCache,
};

/**
 * Ánh xạ loại entity sang các trường có thể dịch.
 */
const TRANSLATABLE_FIELDS = {
  product: [
    'name', 'description', 'brand', 'specs', 'technicalDescription', 'descriptionImages', 'promotions',
  ],
  brand: ['name', 'description'],
  userContent: ['title', 'content'],
  coupon: ['name', 'description', 'codeDescription', 'termsAndConditions'],
  order: ['customerNotes', 'shippingNotes', 'adminNotes', 'statusMessage'],
  banner: ['title', 'description', 'ctaText', 'altText'],
  testimonial: ['content', 'authorName', 'authorTitle', 'authorCompany'],
};

const NO_VALIDATION_ERRORS = {
  $or: [
    { validationErrors: { $exists: false } },
    { validationErrors: { $size: 0 } },
  ],
};
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

const hasRequiredProductFields = (product) => (
  hasText(product?.name)
  && hasText(product?.brand)
);

const hasValidSourceProductFields = (product) => hasRequiredProductFields(product);

const getSpecEntries = (specs) => {
  if (specs instanceof Map) return [...specs.entries()];
  if (specs && typeof specs === 'object') return Object.entries(specs);
  return [];
};

const getSpecKeyLookup = (lang) => Object.entries(specKeyTranslations).reduce((lookup, [canonicalKey, labels]) => {
  const localizedLabel = labels[lang] || labels.vi || canonicalKey;
  lookup.set(canonicalKey, localizedLabel);
  Object.values(labels).forEach((label) => lookup.set(label, localizedLabel));
  return lookup;
}, new Map());

const localizeProductSpecs = (specs, lang) => {
  const keyLookup = getSpecKeyLookup(lang);
  const localizedSpecs = {};

  getSpecEntries(specs).forEach(([rawKey, value]) => {
    const key = String(rawKey || '').trim();
    if (!key) return;

    const translatedKey = keyLookup.get(key)
      || keyLookup.get(normalizeSpecFieldName(key))
      || key;
    localizedSpecs[translatedKey] = value;
  });

  return localizedSpecs;
};

const getStaticSpecLabels = (specs, lang) => {
  const labels = {};
  getSpecEntries(specs).forEach(([rawKey]) => {
    const canonicalKey = getCanonicalSpecKey(rawKey);
    if (!canonicalKey) return;
    const translation = specKeyTranslations[canonicalKey];
    labels[canonicalKey] = translation?.[lang] || translation?.vi || translation?.en || canonicalKey;
  });
  return labels;
};

const localizeProductSpecData = async (specs, lang, preloadedLabels = null) => {
  await registerUnknownSpecKeys(specs);
  const labels = preloadedLabels || await getSpecKeyLabels(specs, lang);
  const localizedSpecs = {};
  const specLabels = {};

  getSpecEntries(specs).forEach(([rawKey, value]) => {
    const key = String(rawKey || '').trim();
    const canonicalKey = getCanonicalSpecKey(key);
    if (!key || !canonicalKey) return;

    localizedSpecs[canonicalKey] = value;
    specLabels[canonicalKey] = labels[canonicalKey] || key;
  });

  return { specs: localizedSpecs, specLabels };
};

const localizeProductSpecFields = async (entity, lang, preloadedLabels = null) => {
  if (!entity || !lang) return entity;

  try {
    const localizedSpecData = await localizeProductSpecData(entity.specs, lang, preloadedLabels);
    return {
      ...entity,
      ...localizedSpecData,
    };
  } catch (error) {
    return {
      ...entity,
      specs: localizeProductSpecs(entity.specs, lang),
      specLabels: getStaticSpecLabels(entity.specs, lang),
    };
  }
};

const getBatchSpecLabels = async (entities, targetLang) => {
  const specs = {};
  entities.forEach((entity) => {
    getSpecEntries(entity?.specs).forEach(([key, value]) => {
      specs[key] = value;
    });
  });
  return getSpecKeyLabels(specs, targetLang);
};

const hasCompleteProductTranslation = (sourceProduct, translation) => {
  if ((Array.isArray(translation?.validationErrors) && translation.validationErrors.length > 0)
    || containsNoInputTranslationResponse(translation)
    || !hasRequiredProductFields(translation)
    || (hasText(sourceProduct?.description) && !hasText(translation?.description))) return false;
  const sourceSpecKeys = new Set(getSpecEntries(sourceProduct?.specs)
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim())
    .map(([key]) => getCanonicalSpecKey(key))
    .filter(Boolean));
  const translatedSpecKeys = new Set(getSpecEntries(translation?.specs)
    .filter(([, value]) => hasText(value))
    .map(([key]) => getCanonicalSpecKey(key))
    .filter(Boolean));

  return [...sourceSpecKeys].every((key) => translatedSpecKeys.has(key));
};

const hasValidProductTranslation = (translation, sourceProduct) => (
  translation?.status === 'success'
  && translation?.qualityStatus === 'approved'
  && translation?.sourceHash === getProductTranslationSourceHash(sourceProduct)
  && hasCompleteProductTranslation(sourceProduct, translation)
);

async function getTranslationReadyProductIds(products, options = {}) {
  const { maxTimeMS = 5000, timeoutMs = 7000 } = options;
  const requiredLanguages = SUPPORTED_LANGUAGES.map(({ code }) => code);
  const productsById = new Map(
    products
      .map((product) => [product._id?.toString() || product.id, product])
      .filter(([productId]) => Boolean(productId))
  );
  const productIds = [...productsById.keys()];

  if (productIds.length === 0) return new Set();

  const translations = await withTimeout(
    CACHE_MODELS.product.find({
      entityId: { $in: productIds },
      targetLang: { $in: requiredLanguages },
      status: 'success',
      qualityStatus: 'approved',
      ...NO_VALIDATION_ERRORS,
    })
      .select('entityId targetLang status qualityStatus sourceHash name brand description specs -_id')
      .maxTimeMS(maxTimeMS)
      .lean(),
    timeoutMs
  );
  const validLanguagesByProduct = new Map();

  translations
    .filter((translation) => hasValidProductTranslation(translation, productsById.get(String(translation.entityId))))
    .forEach((translation) => {
    const productId = String(translation.entityId);
    const languages = validLanguagesByProduct.get(productId) || new Set();
    languages.add(translation.targetLang);
    validLanguagesByProduct.set(productId, languages);
  });

  return new Set(productIds.filter((productId) => {
    const product = productsById.get(productId);
    const validLanguages = validLanguagesByProduct.get(productId) || new Set();
    const hasVietnameseSource = hasValidSourceProductFields(product);
    const hasVietnameseCache = validLanguages.has('vi');

    return hasRequiredProductFields(product)
      && (hasVietnameseSource || hasVietnameseCache)
      && requiredLanguages
        .filter((language) => language !== 'vi')
        .every((language) => validLanguages.has(language));
  }));
}

const refreshTranslationReadiness = async (productIds, options = {}) => {
  const ids = [...new Set((productIds || []).map((id) => String(id)).filter(Boolean))];
  if (ids.length === 0) {
    return { matchedCount: 0, modifiedCount: 0, translationReadyCount: 0, translationNotReadyCount: 0 };
  }

  const products = await Product.find({ _id: { $in: ids } })
    .select('_id name description brand specs technicalDescription descriptionImages promotions')
    .lean();
  const readyIds = await getTranslationReadyProductIds(products, options);
  const readyIdSet = new Set([...readyIds].map(String));

  const result = await Product.bulkWrite(products.map((product) => ({
    updateOne: {
      filter: { _id: product._id },
      update: {
        $set: {
          translationReady: readyIdSet.has(String(product._id)),
          translationReadinessCheckedAt: new Date(),
        },
      },
    },
  })));
  await syncProductLocalizedSlugs(ids).catch((error) => {
    console.warn('[TRANSLATION_READINESS] Failed to sync localized product slugs:', error.message);
  });

  return {
    matchedCount: result.matchedCount || 0,
    modifiedCount: result.modifiedCount || 0,
    translationReadyCount: readyIds.size,
    translationNotReadyCount: products.length - readyIds.size,
  };
};

/**
 * Áp dụng bản dịch cho một entity.
 * @param {Object} entity - Entity gốc từ DB
 * @param {String} entityType - 'product' | 'brand' | 'userContent'
 * @param {String} targetLang - Ngôn ngữ đích (ví dụ: 'en', 'fr')
 * @param {Object} translation - Đối tượng bản dịch trong cache từ DB
 * @returns {Object} Entity đã được áp dụng bản dịch
 */
function buildLegacyProductTranslation(translations, sourceProduct) {
  if (translations.length === 0) return null;

  const data = { specs: {} };
  const descriptionImageAlts = new Map();
  const promotionTexts = new Map();

  translations.forEach((translation) => {
    switch (translation.entityType) {
      case 'product_name':
        data.name = translation.translatedText;
        break;
      case 'product_description':
        data.description = translation.translatedText;
        break;
      case 'product_brand':
        data.brand = translation.translatedText;
        break;
      case 'product_spec':
        if (translation.specKey) data.specs[translation.specKey] = translation.translatedText;
        break;
      case 'product_technical_description':
        data.technicalDescription = translation.translatedText;
        break;
      case 'product_description_image_alt':
        if (/^descriptionImages\.\d+\.alt$/.test(translation.fieldKey || '')) {
          descriptionImageAlts.set(translation.fieldKey, translation.translatedText);
        }
        break;
      case 'product_promotion':
        if (/^promotions\.\d+\.(title|giftProductName|scope|discountText)$/.test(translation.fieldKey || '')) {
          promotionTexts.set(translation.fieldKey, translation.translatedText);
        }
        break;
    }
  });

  if (descriptionImageAlts.size > 0 && Array.isArray(sourceProduct?.descriptionImages)) {
    data.descriptionImages = sourceProduct.descriptionImages.map((image, index) => ({
      ...image,
      alt: descriptionImageAlts.get(`descriptionImages.${index}.alt`) || image.alt || '',
    }));
  }
  if (promotionTexts.size > 0 && Array.isArray(sourceProduct?.promotions)) {
    data.promotions = sourceProduct.promotions.map((promotion, index) => {
      const localized = { ...promotion };
      ['title', 'giftProductName', 'scope', 'discountText'].forEach((field) => {
        const translation = promotionTexts.get(`promotions.${index}.${field}`);
        if (translation) localized[field] = translation;
      });
      return localized;
    });
  }

  return data;
}

const getLegacyProductTranslationMap = async (products, targetLang) => {
  if (!products.length) return new Map();

  const productsById = new Map(products.map((product) => [
    String(product._id?.toString() || product.id),
    product,
  ]));
  const entityIds = [...productsById.keys()];

  try {
    const records = await withTimeout(
      LiveTranslationCache.find({
        entityId: { $in: entityIds },
        targetLang,
        entityType: {
          $in: [
            'product_name',
            'product_description',
            'product_brand',
            'product_spec',
            'product_technical_description',
            'product_description_image_alt',
            'product_promotion',
          ],
        },
        status: 'success',
        qualityStatus: 'approved',
        ...NO_VALIDATION_ERRORS,
      })
        .select('entityId entityType specKey fieldKey translatedText -_id')
        .maxTimeMS(5000)
        .lean(),
      7000
    );
    const grouped = new Map();
    records.forEach((record) => {
      const translations = grouped.get(String(record.entityId)) || [];
      translations.push(record);
      grouped.set(String(record.entityId), translations);
    });
    return new Map([...grouped].map(([entityId, translations]) => [
      entityId,
      buildLegacyProductTranslation(translations, productsById.get(entityId)),
    ]));
  } catch (error) {
    console.error('[translationHelper] Error fetching legacy product translations:', error);
    return new Map();
  }
};

function applyTranslationOverlay(entity, entityType, translation) {
  if (!translation) return entity;
  if (!entity) return entity;

  const result = { ...entity };
  const translatableFields = TRANSLATABLE_FIELDS[entityType] || [];

  translatableFields.forEach(field => {
    const value = entityType === 'product'
      ? restoreNoInputTranslationResponses(translation[field], entity[field])
      : translation[field];
    const isEmptyStructuredValue = ['descriptionImages', 'promotions'].includes(field)
      && Array.isArray(value)
      && value.length === 0;
    if (!(field in translation) || !value || isEmptyStructuredValue) return;

    if (field === 'specs' && value instanceof Map) {
      result[field] = new Map(value);
    } else {
      result[field] = value;
    }
  });

  return result;
}

/**
 * Áp dụng bản dịch cho thương hiệu lồng trong sản phẩm nhưng giữ nguyên dữ liệu danh mục gốc.
 * @param {Object} product - Đối tượng sản phẩm (có thể chứa category/brand lồng bên trong)
 * @param {String} targetLang - Ngôn ngữ đích
 * @param {Object} brandTranslationMap - Bản dịch thương hiệu đã được tải trước
 * @returns {Object} Sản phẩm có tên thương hiệu đã dịch
 */
function applyNestedTranslations(product, targetLang, brandTranslationMap = {}) {
  if (!product) return product;

  const result = { ...product };

  // Một số dữ liệu cũ lưu brand dưới dạng object, dù thông thường brand là chuỗi.
  if (result.brand && typeof result.brand === 'object' && result.brand._id) {
    const brandId = result.brand._id?.toString() || result.brand.id;

    if (brandTranslationMap[brandId]) {
      result.brand = {
        ...result.brand,
        name: brandTranslationMap[brandId].name || result.brand.name,
      };
    }
    // Giữ nguyên brand.name khi chưa có bản dịch; dữ liệu gốc thường là tiếng Việt.
  }

  return result;
}

/**
 * Áp dụng bản dịch cho danh sách entity (BATCH MODE).
 * @param {Array} entities - Danh sách entity
 * @param {String} entityType - 'product' | 'brand' | 'userContent'
 * @param {String} targetLang - Ngôn ngữ đích
 * @returns {Promise<Array>} Danh sách entity đã được áp dụng bản dịch
 */
async function overlayTranslationBatch(entities, entityType, targetLang) {
  if (!entities || entities.length === 0) {
    return entities;
  }

  const CacheModel = CACHE_MODELS[entityType];
  if (!CacheModel) {
    console.warn(`[translationHelper] Unknown entity type: ${entityType}`);
    return entities;
  }

  try {
    const entityIds = entities.map(e => e._id?.toString() || e.id);
    const translations = await CacheModel.find({
      entityId: { $in: entityIds },
      targetLang,
      status: 'success',
      ...(entityType === 'product' ? { qualityStatus: 'approved', ...NO_VALIDATION_ERRORS } : {}),
    }).lean();

    if (entityType === 'product') {
      console.log(`[translationHelper] Query ${entityType} cache for lang=${targetLang}: found ${translations.length} of ${entityIds.length} entities`);
    }

    const translationMap = {};
    translations.forEach(t => {
      translationMap[t.entityId] = t;
    });
    const legacyTranslationMap = entityType === 'product' && translations.length < entities.length
      ? await getLegacyProductTranslationMap(entities, targetLang)
      : new Map();


    let brandTranslationMap = {};

    if (entityType === 'product') {

      const brandIds = entities
        .filter(e => e.brand && typeof e.brand === 'object' && e.brand._id)
        .map(e => e.brand._id?.toString() || e.brand.id);

      if (brandIds.length > 0) {
        const brandTranslations = await BrandCatalogTranslationCache.find({
          entityId: { $in: brandIds },
          targetLang,
          status: 'success',
        qualityStatus: 'approved',
        ...NO_VALIDATION_ERRORS,
      }).lean();

        brandTranslations.forEach(t => {
          brandTranslationMap[t.entityId] = t;
        });
      }
    }

    const batchSpecLabels = entityType === 'product'
      ? await getBatchSpecLabels(entities, targetLang)
      : null;

    const result = await Promise.all(entities.map(async (entity, idx) => {
      const entityId = entity._id?.toString() || entity.id;
      const translation = translationMap[entityId] || legacyTranslationMap.get(String(entityId));
      let overlayed = applyTranslationOverlay(entity, entityType, translation);

  
      if (entityType === 'product') {
        overlayed = applyNestedTranslations(overlayed, targetLang, brandTranslationMap);
        overlayed = await localizeProductSpecFields(overlayed, targetLang, batchSpecLabels);
      }

      if (idx === 0 && entityType === 'product') {
        console.log(`[translationHelper][${entityType}][${targetLang}] First entity keys:`, Object.keys(overlayed));
      }

      return overlayed;
    }));

    return result;
  } catch (error) {
    console.error(`[translationHelper] Error overlaying ${entityType} translations:`, error);
    // Giữ dữ liệu gốc nếu không thể áp dụng bản dịch.
    return entities;
  }
}

/**
 * Áp dụng bản dịch cho một entity.
 * @param {Object} entity - Một entity
 * @param {String} entityType - 'product' | 'brand' | 'userContent'
 * @param {String} targetLang - Ngôn ngữ đích
 * @returns {Promise<Object>} Entity đã được áp dụng bản dịch
 */
async function overlayTranslation(entity, entityType, targetLang) {
  if (!entity) {
    return entity;
  }

  const CacheModel = CACHE_MODELS[entityType];
  if (!CacheModel) {
    console.warn(`[translationHelper] Unknown entity type: ${entityType}`);
    return entity;
  }

  try {
    const entityId = entity._id?.toString() || entity.id;
    let translation = await CacheModel.findOne({
      entityId,
      targetLang,
      status: 'success',
      ...(entityType === 'product' ? { qualityStatus: 'approved', ...NO_VALIDATION_ERRORS } : {}),
    }).lean();
    if (!translation && entityType === 'product') {
      translation = (await getLegacyProductTranslationMap([entity], targetLang)).get(String(entityId));
    }

    let overlayed = applyTranslationOverlay(entity, entityType, translation);


    if (entityType === 'product') {
      let brandTranslationMap = {};


      if (overlayed.brand && typeof overlayed.brand === 'object' && overlayed.brand._id) {
        const brandId = overlayed.brand._id?.toString() || overlayed.brand.id;
        const brandTranslation = await BrandCatalogTranslationCache.findOne({
          entityId: brandId,
          targetLang,
          status: 'success',
        }).lean();
        if (brandTranslation) {
          brandTranslationMap[brandId] = brandTranslation;
        }
      }

      overlayed = applyNestedTranslations(overlayed, targetLang, brandTranslationMap);
      overlayed = await localizeProductSpecFields(overlayed, targetLang);
    }

    return overlayed;
  } catch (error) {
    console.error(`[translationHelper] Error overlaying ${entityType} translation:`, error);
    return entity;
  }
}

/**
 * Áp dụng bản dịch cho một entity theo chuỗi dự phòng.
 * @param {Object} entity - Một entity
 * @param {String} entityType - 'product' | 'brand' | 'userContent'
 * @param {String} targetLang - Ngôn ngữ đích
 * @returns {Promise<Object>} Entity đã được áp dụng bản dịch dự phòng
 */
async function overlayTranslationWithFallback(entity, entityType, targetLang) {
  if (!entity) {
    return entity;
  }

  const CacheModel = CACHE_MODELS[entityType];
  if (!CacheModel) {
    console.warn(`[translationHelper] Unknown entity type: ${entityType}`);
    return entity;
  }

  try {
    const entityId = entity._id?.toString() || entity.id;

    // Chỉ lấy bản dịch đúng ngôn ngữ yêu cầu, không dùng ngôn ngữ thay thế.
    let translation = await CacheModel.findOne({
      entityId,
      targetLang,
      status: 'success',
      ...(entityType === 'product' ? { qualityStatus: 'approved', ...NO_VALIDATION_ERRORS } : {}),
    }).lean();
    if (!translation && entityType === 'product') {
      translation = (await getLegacyProductTranslationMap([entity], targetLang)).get(String(entityId));
    }

    let overlayed = applyTranslationOverlay(entity, entityType, translation);


    if (entityType === 'product') {
      let brandTranslationMap = {};


      if (overlayed.brand && typeof overlayed.brand === 'object' && overlayed.brand._id) {
        const brandId = overlayed.brand._id?.toString() || overlayed.brand.id;

        // Chỉ lấy bản dịch thương hiệu đúng ngôn ngữ yêu cầu.
        const brandTranslation = await BrandCatalogTranslationCache.findOne({
          entityId: brandId,
          targetLang,
          status: 'success',
        }).lean();

        if (brandTranslation) {
          brandTranslationMap[brandId] = brandTranslation;
        }
      }

      overlayed = applyNestedTranslations(overlayed, targetLang, brandTranslationMap);
      overlayed = await localizeProductSpecFields(overlayed, targetLang);
    }

    return overlayed;
  } catch (error) {
    console.error(`[translationHelper] Error overlaying ${entityType} translation with fallback:`, error);
    return entity;
  }
}

/**
 * Áp dụng bản dịch cache theo ánh xạ trường tùy chỉnh.
 * @param {Object} config - Dữ liệu, loại entity, ngôn ngữ và ánh xạ trường.
 * @returns {Promise<Object>} Dữ liệu đã áp dụng bản dịch.
 */
async function applyTranslationCache(config) {
  const { data, type, lang, cacheFields = {} } = config;

  if (!data) return data;

  const CacheModel = CACHE_MODELS[type];
  if (!CacheModel) return data;

  try {
    const ids = Array.isArray(data) ? data.map(d => d._id || d.id) : [data._id || data.id];
    const isBatch = Array.isArray(data);

    const translations = await CacheModel.find({
      entityId: { $in: ids },
      targetLang: lang,
      status: 'success',
      ...(type === 'product' ? { qualityStatus: 'approved' } : {}),
    }).lean();

    const translationMap = {};
    translations.forEach(t => {
      translationMap[t.entityId] = t;
    });

    const mapTranslation = (entity) => {
      const entityId = entity._id?.toString() || entity.id;
      const translation = translationMap[entityId];

      if (!translation) return entity;

      const result = { ...entity };
      Object.entries(cacheFields).forEach(([originalField, translationField]) => {
        if (translation[translationField]) {
          result[originalField] = translation[translationField];
        }
      });

      return result;
    };

    return isBatch ? data.map(mapTranslation) : mapTranslation(data);
  } catch (error) {
    console.error(`[translationHelper] Error in applyTranslationCache:`, error);
    return data;
  }
}

/**
 * Áp dụng bản dịch theo lô cho danh sách sản phẩm.
 * @param {Array} products - Danh sách sản phẩm từ cơ sở dữ liệu.
 * @param {String} lang - Mã ngôn ngữ đích.
 * @returns {Promise<Array>} Danh sách sản phẩm đã dịch.
 */
async function overlayProductTranslations(products, lang) {
  return overlayTranslationBatch(products, 'product', lang);
}

/**
 * Áp dụng bản dịch theo lô cho danh sách thương hiệu.
 */
async function overlayBrandTranslations(brands, lang) {
  return overlayTranslationBatch(brands, 'brand', lang);
}

/**
 * Áp dụng bản dịch theo lô cho nội dung như đơn hàng và banner.
 */
async function overlayUserContentTranslations(items, lang) {
  return overlayTranslationBatch(items, 'userContent', lang);
}

/**
 * Áp dụng bản dịch theo lô cho các loại entity khác.
 */
async function overlayCouponTranslations(coupons, lang) {
  return overlayTranslationBatch(coupons, 'coupon', lang);
}

async function overlayOrderTranslations(orders, lang) {
  return overlayTranslationBatch(orders, 'order', lang);
}

async function overlayBannerTranslations(banners, lang) {
  return overlayTranslationBatch(banners, 'banner', lang);
}

async function overlayTestimonialTranslations(testimonials, lang) {
  return overlayTranslationBatch(testimonials, 'testimonial', lang);
}

/**
 * Lấy bản dịch cache đúng ngôn ngữ được yêu cầu, không dùng ngôn ngữ thay thế.
 * @param {String} entityId - ID entity.
 * @param {String} entityType - Loại entity.
 * @param {String} requestedLang - Mã ngôn ngữ yêu cầu.
 * @returns {Promise<Object|null>} Bản dịch hoặc null.
 */
async function getTranslationWithFallback(entityId, entityType, requestedLang) {
  if (!entityId || !entityType) {
    return null;
  }

  const CacheModel = CACHE_MODELS[entityType];
  if (!CacheModel) {
    console.warn(`[translationHelper] Unknown entity type: ${entityType}`);
    return null;
  }

  // Chỉ lấy bản dịch đúng ngôn ngữ yêu cầu, không dùng ngôn ngữ thay thế.
  try {
    const translation = await CacheModel.findOne({
      entityId: String(entityId),
      targetLang: requestedLang,
      status: 'success',
      ...(entityType === 'product' ? { qualityStatus: 'approved', ...NO_VALIDATION_ERRORS } : {}),
    }).lean();

    if (translation) {
      return {
        ...translation,
        appliedLang: requestedLang,
        fallbackUsed: false,
      };
    }

    return null;
  } catch (error) {
    console.error(`[translationHelper] Error fetching translation:`, error);
    return null;
  }
}

/**
 * Áp dụng bản dịch cache đúng ngôn ngữ đích cho danh sách entity.
 * @param {Array} entities - Danh sách entity cần dịch.
 * @param {String} entityType - Loại entity.
 * @param {String} targetLang - Mã ngôn ngữ đích.
 * @returns {Promise<Array>} Danh sách entity có bản dịch phù hợp.
 */
async function overlayTranslationBatchWithFallback(entities, entityType, targetLang) {
  if (!entities || entities.length === 0) {
    return entities;
  }

  const CacheModel = CACHE_MODELS[entityType];
  if (!CacheModel) {
    console.warn(`[translationHelper] Unknown entity type: ${entityType}`);
    return entities;
  }

  try {
    const entityIds = entities.map(e => e._id?.toString() || e.id);

    const translations = await withTimeout(
      CacheModel.find({
        entityId: { $in: entityIds },
        targetLang,
        status: 'success',
        ...(entityType === 'product' ? { qualityStatus: 'approved', ...NO_VALIDATION_ERRORS } : {}),
      })
        .select('entityId targetLang status qualityStatus name brand description specs technicalDescription descriptionImages promotions -_id')
        .maxTimeMS(5000)
        .lean(),
      7000
    );

    const translationMap = {};
    translations.forEach(t => {
      translationMap[t.entityId] = {
        ...t,
        appliedLang: targetLang,
        fallbackUsed: false,
      };
    });
    const legacyTranslationMap = entityType === 'product' && translations.length < entities.length
      ? await getLegacyProductTranslationMap(entities, targetLang)
      : new Map();


    let brandTranslationMap = {};

    if (entityType === 'product') {

      const brandIds = entities
        .filter(e => e.brand && typeof e.brand === 'object' && e.brand._id)
        .map(e => e.brand._id?.toString() || e.brand.id);

      if (brandIds.length > 0) {
        // Chỉ truy vấn bản dịch đúng ngôn ngữ được yêu cầu cho thương hiệu
        const brandTranslations = await BrandCatalogTranslationCache.find({
          entityId: { $in: brandIds },
          targetLang,
          status: 'success',
        qualityStatus: 'approved',
        ...NO_VALIDATION_ERRORS,
      }).lean();

        brandTranslations.forEach(t => {
          brandTranslationMap[t.entityId] = t;
        });
      }
    }

    const batchSpecLabels = entityType === 'product'
      ? await getBatchSpecLabels(entities, targetLang)
      : null;

    const result = await Promise.all(entities.map(async (entity) => {
      const entityId = entity._id?.toString() || entity.id;
      const translation = translationMap[entityId] || legacyTranslationMap.get(String(entityId));
      let overlayed = translation ? applyTranslationOverlay(entity, entityType, translation) : entity;

  
      if (entityType === 'product') {
        overlayed = applyNestedTranslations(overlayed, targetLang, brandTranslationMap);
        overlayed = await localizeProductSpecFields(overlayed, targetLang, batchSpecLabels);
      }

      return overlayed;
    }));

    return result;
  } catch (error) {
    console.error(`[translationHelper] Error overlaying ${entityType} translations:`, error);
    return entities;
  }
}

/**
 * Lấy bản dịch đã lưu của entity theo ID.
 */
async function getLocalizedEntity(entityId, entityType, locale) {
  if (!entityId || !entityType || !locale) {
    return null;
  }

  const cacheModel = CACHE_MODELS[entityType];
  if (!cacheModel) {
    console.warn(`[translationHelper] Unknown entity type: ${entityType}`);
    return null;
  }

  try {
    const cache = await cacheModel.findOne({
      entityId: String(entityId),
      targetLang: locale,
      status: 'success',
      ...(entityType === 'product' ? { qualityStatus: 'approved', ...NO_VALIDATION_ERRORS } : {}),
    }).lean();

    if (!cache) {
      return null;
    }

    return cache.toObject ? cache.toObject() : cache;
  } catch (error) {
    console.error(`[translationHelper] Error fetching localized entity:`, error);
    return null;
  }
}

module.exports = {
  overlayTranslationBatch,
  overlayProductTranslations,
  overlayBrandTranslations,
  overlayUserContentTranslations,

  overlayCouponTranslations,
  overlayOrderTranslations,
  overlayBannerTranslations,
  overlayTestimonialTranslations,

  getTranslationWithFallback,
  overlayTranslationBatchWithFallback,
  overlayTranslationWithFallback,

  overlayTranslation,
  getLocalizedEntity,
  localizeProductSpecs,
  localizeProductSpecFields,

  applyTranslationCache,

  CACHE_MODELS,
  TRANSLATABLE_FIELDS,
  getTranslationReadyProductIds,
  refreshTranslationReadiness,
};
