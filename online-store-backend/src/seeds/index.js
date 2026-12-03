/**
 * Điều phối các module seed và pipeline sản phẩm.
 */

require('dotenv').config();
const { spawnSync } = require('child_process');
const mongoose = require('mongoose');
const LiveTranslationCache = require('../models/LiveTranslationCache');
const seedLogger = require('../utils/seedLogger');
const translationReporter = require('../utils/translationReporter');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');
const { connectMongo } = require('../config/mongoConnection');
const validationConfig = require('../config/translationValidation');
const { runProductSeedPipeline, runScraper } = require('./productSeedPipeline');

/**
 * Điều phối quy trình seed dữ liệu nền và sản phẩm.
 *
 * Cách dùng:
 * npm run seed -- --dry-run              - Chạy thử, không ghi Product hoặc gọi crawler
 * npm run seed -- --incremental          - Chỉ dịch các mục còn thiếu
 * npm run seed -- --skip-translate       - Tắt các lệnh gọi dịch thuật
 * npm run seed -- --skip-reviewer-avatars - Bỏ qua tải ảnh đại diện người đánh giá
 * npm run seed:post-products             - Seed dữ liệu phụ thuộc sau khi nhập Product
 * npm run seed -- --i18n-only            - Chỉ seed ngôn ngữ và bản dịch
 * npm run seed -- --shutdown-machine     - Tắt Windows sau khi tạo báo cáo
 *
 * DRY_RUN=true cho phép chạy thử mà không gọi dịch vụ AI.
 * INCREMENTAL_SEED=true bỏ qua các mục đã được dịch.
 *
 * LAYER 1 khởi tạo ngôn ngữ và bản dịch trước các module khác.
 * LAYER 2 khởi tạo các thực thể cốt lõi.
 * Sau khi nhập Product, chạy seed:post-products để tạo dữ liệu liên quan.
 */

// ==================== Nạp registry và tiện ích ====================

const { SEED_MODULES, SEED_PHASES, resolveModules, listModules } = require('./seedRegistry');
const CategoryFactory = require('../factories/categoryFactory');

// ==================== Hàm seed chính ====================

/** Phân tích các tham số dòng lệnh. */
function parseCliArgs() {
  const args = process.argv.slice(2);

  // Đọc danh sách module hoặc module chạy độc lập từ tham số dòng lệnh.
  let modules = null;
  let onlyModule = null;
  let phase = null;
  let file = null;
  let directory = null;
  let scrapeTarget = null;
  let languages = null;
  let batchSize = null;

  args.forEach(arg => {
    if (arg.startsWith('--modules=')) {
      modules = arg.replace('--modules=', '').split(',').map(m => m.trim());
    }
    if (arg.startsWith('--only-module=')) {
      onlyModule = arg.replace('--only-module=', '').trim();
    }
    if (arg.startsWith('--phase=')) {
      phase = arg.replace('--phase=', '').trim();
    }
    if (arg.startsWith('--file=')) {
      file = arg.replace('--file=', '').trim();
    }
    if (arg.startsWith('--directory=')) {
      directory = arg.replace('--directory=', '').trim();
    }
    if (arg.startsWith('--scrape=')) {
      scrapeTarget = arg.replace('--scrape=', '').trim();
    }
    if (arg.startsWith('--languages=')) {
      languages = arg.replace('--languages=', '').split(',').map(language => language.trim()).filter(Boolean);
    }
    if (arg.startsWith('--batch-size=')) {
      batchSize = Number(arg.replace('--batch-size=', '').trim());
    }
  });

  return {
    dryRun: args.includes('--dry-run'),
    incremental: args.includes('--incremental'),
    i18nOnly: args.includes('--i18n-only'),
    all: args.includes('--all'),
    list: args.includes('--list'),
    modules,
    onlyModule,
    phase,
    file,
    directory,
    scrapeTarget,
    languages,
    batchSize,
    skipScrape: args.includes('--skip-scrape'),
    forceScrape: args.includes('--force-scrape'),
    skipTranslate: args.includes('--skip-translate'),
    skipReviewerAvatars: args.includes('--skip-reviewer-avatars'),
    shutdownMachine: args.includes('--shutdown-machine'),
  };
}

const requestMachineShutdown = ({ enabled, success }) => {
  if (!enabled) return;

  if (process.platform !== 'win32') {
    seedLogger.warn('Machine shutdown is only supported on Windows; process will exit normally.');
    return;
  }

  const delaySeconds = success ? 60 : 0;

  const result = spawnSync(
    'shutdown.exe',
    ['/s', '/t', String(delaySeconds)],
    { stdio: 'ignore', windowsHide: true },
  );

  if (result.error || result.status !== 0) {
    seedLogger.error(`Failed to schedule Windows shutdown: ${result.error?.message || `exit code ${result.status}`}`);
  }
};

const finalizeSeed = ({ cliArgs, status, exitCode }) => {
  seedLogger.setStatus(status);
  if (cliArgs.shutdownMachine) {
    const message = exitCode === 0
      ? 'Seed completed successfully. Windows will shut down in 60 seconds.'
      : 'Seed failed. Windows will shut down now after saving the report.';
    seedLogger.log(message);
  }
  const reports = seedLogger.generateReports();
  requestMachineShutdown({
    enabled: cliArgs.shutdownMachine,
    success: exitCode === 0,
  });
  return reports;
};

/** Điều phối các module seed theo thứ tự phụ thuộc. */
const seed = async () => {
  try {
    const cliArgs = parseCliArgs();

    // ==================== Xử lý cờ --list ====================
    if (cliArgs.list) {
      listModules();
      process.exit(0);
    }

    // ==================== Thiết lập chế độ chạy ====================

    if (cliArgs.dryRun) {
      seedLogger.log(`${CLI_SYMBOLS.test} DRY RUN MODE: Using mock data, skipping AI translations\n`);
      process.env.DRY_RUN = 'true';
    }

    if (cliArgs.incremental) {
      seedLogger.log(`${CLI_SYMBOLS.progress} INCREMENTAL MODE: Only translating missing items\n`);
      process.env.INCREMENTAL_SEED = 'true';
    }

    if (cliArgs.skipTranslate) {
      process.env.ENABLE_DYNAMIC_SPEC_KEY_TRANSLATION = 'false';
      seedLogger.log(`${CLI_SYMBOLS.skip} SKIP TRANSLATE MODE: All seed translation calls are disabled\n`);
    }

    if (cliArgs.i18nOnly) {
      seedLogger.log(`${CLI_SYMBOLS.globe} i18n ONLY (LAYER 1): Seeding languages, translations and spec labels\n`);
    }

    const isFullProductSeed = cliArgs.all
      || (!cliArgs.phase && !cliArgs.onlyModule && !cliArgs.modules && !cliArgs.i18nOnly);
    const hasExplicitProductInput = Boolean(cliArgs.file || cliArgs.directory);
    let scrapedBeforeSeed = false;

    if (isFullProductSeed && !cliArgs.dryRun && !cliArgs.skipScrape && !hasExplicitProductInput) {
      seedLogger.log(`${CLI_SYMBOLS.progress} Crawler chạy trước các module seed để tạo dữ liệu sản phẩm mới\n`);
      await runScraper(cliArgs.scrapeTarget || 'all');
      scrapedBeforeSeed = true;
    }

    // ==================== Xác định các module cần chạy ====================
    let modulesToRun = [];

    if (cliArgs.phase) {
      const phaseModules = {
        'pre-products': SEED_PHASES.preProducts,
        'post-products': SEED_PHASES.postProducts,
      }[cliArgs.phase];
      if (!phaseModules) {
        throw new Error(`Unknown seed phase: ${cliArgs.phase}`);
      }
      modulesToRun = [...phaseModules];
      seedLogger.log(`${CLI_SYMBOLS.target} PHASE mode: Running ${cliArgs.phase} [${modulesToRun.join(', ')}]\n`);
    } else if (cliArgs.onlyModule) {
      // --only-module=foo chỉ chạy module được chỉ định, không chạy dependency.
      modulesToRun = [cliArgs.onlyModule];
      seedLogger.log(`${CLI_SYMBOLS.target} ONLY-MODULE mode: Running ${cliArgs.onlyModule} (no dependencies)\n`);
    } else if (cliArgs.modules) {
      // --modules=foo,bar chạy các module được chọn cùng dependency của chúng.
      modulesToRun = resolveModules(cliArgs.modules);
      seedLogger.log(`${CLI_SYMBOLS.package} MODULES mode: Running [${modulesToRun.join(', ')}]\n`);
    } else if (cliArgs.i18nOnly) {
      modulesToRun = resolveModules(['languages', 'translations', 'specKeyCache']);
    } else {
      const runFullPipeline = cliArgs.all || !cliArgs.phase && !cliArgs.onlyModule && !cliArgs.modules && !cliArgs.i18nOnly;
      modulesToRun = [...SEED_PHASES.preProducts];
      if (runFullPipeline) {
        modulesToRun.push('__product-pipeline__');
        if (!cliArgs.dryRun) modulesToRun.push(...SEED_PHASES.postProducts);
        const translationStep = cliArgs.skipTranslate ? 'skip translation' : 'translation';
        seedLogger.log(`${CLI_SYMBOLS.package} FULL MODE: crawler -> baseline -> import -> ${translationStep} -> post-products\n`);
      } else {
        seedLogger.log(`${CLI_SYMBOLS.package} PRE-PRODUCTS MODE: Running baseline modules before product import\n`);
      }
    }

    // ==================== Kết nối cơ sở dữ liệu ====================

    // Kết nối MongoDB bằng MONGO_URI.
    if (!process.env.MONGO_URI) {
      throw new Error('MONGO_URI environment variable is not set');
    }

    await connectMongo();

    // ==================== Chạy seed theo module ====================
    seedLogger.log(`\n${CLI_SYMBOLS.package} Executing ${modulesToRun.length} modules...\n`);

    // Lưu kết quả để truyền dữ liệu giữa các seeder.
    const seedContext = {
      users: null,
      categories: null,
      products: null,
      customers: null,
      locations: null,
    };

    for (const moduleName of modulesToRun) {
      if (moduleName === '__product-pipeline__') {
        const pipelineSummary = await runProductSeedPipeline({
          dryRun: cliArgs.dryRun,
          file: cliArgs.file,
          directory: cliArgs.directory,
          scrapeTarget: cliArgs.scrapeTarget,
          forceScrape: cliArgs.forceScrape,
          languages: cliArgs.languages,
          batchSize: cliArgs.batchSize,
          skipScrape: cliArgs.skipScrape || scrapedBeforeSeed,
          skipTranslate: cliArgs.skipTranslate,
        });
        seedLogger.log(`${CLI_SYMBOLS.success} Product pipeline completed: ${JSON.stringify(pipelineSummary)}\n`);
        continue;
      }

      const module = SEED_MODULES[moduleName];
      if (!module) {
        seedLogger.warn(`Unknown module: ${moduleName}`);
        continue;
      }

      try {
        seedLogger.log(`${CLI_SYMBOLS.run}  Running: ${module.name}`);

        // Truyền context để seeder dùng kết quả từ module trước.
        const seederFn = module.seeder;
        let result = null;

        if (['specTranslations', 'reviews', 'orders', 'coupons'].includes(moduleName)) {
          if (!seedContext.products) {
            const Product = require('../models/Product');
            seedContext.products = await Product.find({ isDeleted: false }).lean();
          }
          if (seedContext.products.length === 0) {
            throw new Error('Cannot run post-products seed without imported products');
          }
        }

        // Truyền tham số riêng cho các seeder cần dữ liệu đầu vào.
        if (moduleName === 'aboutMedia') {
          result = await seederFn({ dryRun: cliArgs.dryRun });
        } else if (moduleName === 'addresses') {
          if (!seedContext.customers) {
            const Customer = require('../models/Customer');
            seedContext.customers = await Customer.find().lean();
          }
          result = await seederFn();
        } else if (moduleName === 'reviews') {
          if (!seedContext.products || !seedContext.users) {
            const Product = require('../models/Product');
            const User = require('../models/User');
            seedContext.products = await Product.find().lean();
            seedContext.users = await User.find().lean();
          }
          result = await seederFn(seedContext.products, seedContext.users, {
            skipTranslate: cliArgs.skipTranslate,
            skipReviewerAvatars: cliArgs.skipReviewerAvatars,
          });
        } else if (moduleName === 'orders') {
          if (!seedContext.products || !seedContext.users || !seedContext.customers) {
            const Product = require('../models/Product');
            const User = require('../models/User');
            const Customer = require('../models/Customer');
            seedContext.products = await Product.find().lean();
            seedContext.users = await User.find().lean();
            seedContext.customers = await Customer.find().lean();
          }
          result = await seederFn(seedContext.products, seedContext.users, seedContext.customers);
        } else if (moduleName === 'coupons') {
          if (!seedContext.products || !seedContext.categories) {
            const Product = require('../models/Product');
            const Category = require('../models/Category');
            seedContext.products = await Product.find().lean();
            seedContext.categories = await Category.find().lean();
          }
          result = await seederFn(seedContext.products, seedContext.categories);
        } else if (moduleName === 'specTranslations') {
          result = await seederFn({ skipTranslate: cliArgs.skipTranslate });
        } else if (moduleName === 'locations') {
          if (!seedContext.shippingProviders) {
            // Cần cấu hình shippingProviders trước khi khởi tạo locations.
            if (!modulesToRun.includes('shippingProviders')) {
              seedLogger.warn(`locations requires shippingProviders to run first`);
              continue;
            }
          }
          result = await seederFn();
        } else {
          // Chạy seeder không cần tham số.
          result = await seederFn();
        }

        // Lưu kết quả để các module tiếp theo sử dụng.
        if (moduleName === 'users' && Array.isArray(result)) seedContext.users = result;
        if (moduleName === 'categories' && Array.isArray(result)) seedContext.categories = result;
        if (moduleName === 'customers' && Array.isArray(result)) seedContext.customers = result;
        if (moduleName === 'locations' && Array.isArray(result)) seedContext.locations = result;

        seedLogger.log(`${CLI_SYMBOLS.success} ${module.name}`);
      } catch (error) {
        if (module.importance === 'CRITICAL') {
          seedLogger.error(`CRITICAL module failed: ${moduleName}`);
          throw error;
        } else {
          seedLogger.warn(`${moduleName} failed (non-critical): ${error.message}`);
        }
      }
    }


    // ==================== Tổng kết seed ====================


    const { clearCache } = require('../utils/cacheUtils');
    clearCache('dashboardStats');
    clearCache('dashboardData');
    clearCache('topProducts');
    clearCache('revenueTimeline');
    clearCache('orderStatus');
    seedLogger.log(`${CLI_SYMBOLS.cleanup} Cleared analytics cache for fresh data\n`);

    seedLogger.log(`\n${CLI_SYMBOLS.success} Seeding completed successfully!\n`);
    seedLogger.log(`${CLI_SYMBOLS.chart} Modules executed: ${modulesToRun.join(', ')}\n`);

    // Tạo báo cáo chất lượng bản dịch.
    try {
      // Không lọc targetLang để thống kê tổng hợp trên mọi ngôn ngữ.
      const totalStats = await LiveTranslationCache.aggregate([
        {
          $group: {
            _id: null,
            totalTranslations: { $sum: 1 },
            approved: { $sum: { $cond: [{ $eq: ['$qualityStatus', 'approved'] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $eq: ['$qualityStatus', 'pending'] }, 1, 0] } },
            needsRetranslate: { $sum: { $cond: [{ $eq: ['$qualityStatus', 'needs_retranslate'] }, 1, 0] } },
            rejected: { $sum: { $cond: [{ $eq: ['$qualityStatus', 'rejected'] }, 1, 0] } },
            avgQualityScore: { $avg: '$qualityScore' }
          }
        }
      ]);

      const errorStats = await LiveTranslationCache.aggregate([
        {
          $match: { validationErrors: { $exists: true, $ne: [] } }
        },
        { $unwind: '$validationErrors' },
        {
          $group: {
            _id: '$validationErrors',
            count: { $sum: 1 }
          }
        },
        { $sort: { count: -1 } }
      ]);

      if (totalStats.length > 0) {
        const report = await translationReporter.generateSeedReport(totalStats);
        report.issuesBreakdown = {};
        report.advisoriesBreakdown = {};
        errorStats.forEach(stat => {
          const target = validationConfig.NON_BLOCKING_ERRORS.includes(stat._id)
            ? report.advisoriesBreakdown
            : report.issuesBreakdown;
          target[stat._id] = {
            count: stat.count,
            percentage: totalStats[0].totalTranslations > 0
              ? `${((stat.count / totalStats[0].totalTranslations) * 100).toFixed(2)}%`
              : '0%'
          };
        });
        translationReporter.printSeedReport(report);
        const reportPath = translationReporter.saveReport(report);
        seedLogger.log(`${CLI_SYMBOLS.report} Translation Quality Report saved to ${reportPath}\n`);
      }
    } catch (reportError) {
      seedLogger.warn(`Failed to generate translation report: ${reportError.message}`);
    }


    try {
      const { clearCache } = require('../utils/cacheUtils');
      clearCache('dashboardStats');
      clearCache('revenueTimeline');
      clearCache('orderStatus');
      clearCache('topProducts');
      clearCache('dashboardData');
      seedLogger.log(`${CLI_SYMBOLS.cleanup} ${CLI_SYMBOLS.success} Cleared analytics cache for fresh dashboard data\n`);
    } catch (cacheError) {
      seedLogger.warn(`Failed to clear analytics cache: ${cacheError.message}`);
    }

    const { runDashboardDataCheck } = require('../../scripts/check-dashboard-data');
    await runDashboardDataCheck();

    finalizeSeed({ cliArgs, status: 'COMPLETED', exitCode: 0 });
    process.exit(0);
  } catch (error) {
    const cliArgs = parseCliArgs();
    const errorMessage = error?.message
      || error?.error?.message
      || (error ? String(error) : 'Unknown seeding error');
    const errorStack = error?.stack || error?.error?.stack;
    seedLogger.error(`\nSeeding failed with error: ${errorMessage}`);
    if (errorStack) {
      seedLogger.error(errorStack);
    }
    finalizeSeed({ cliArgs, status: 'FAILED', exitCode: 1 });
    process.exit(1);
  }
};

// ==================== Thực thi ====================

seed();
