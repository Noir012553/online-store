require('dotenv').config();
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const mongoose = require('mongoose');
const retranslateSeeder = require('../seeds/retranslateSeeder');
const { CLI_SYMBOLS } = require('../utils/cliSymbols');
const {
  acquireDatabaseLock,
  acquireProgressLock,
  hydrateCheckpoint,
  openCheckpoint,
  removeCheckpoint,
  removeDurableCheckpoint,
  clearUnfixedCheckpointEntries,
  getDatabaseScope,
  getRetranslationLockKey,
} = require('../utils/retranslateProgress');
const { getMillisecondsUntilNextUtcMidnight } = require('../utils/utcSchedule');
const { parseProductId } = require('../utils/retranslateProductFilter');
const { parseRetranslateLanguages } = require('../utils/retranslateLanguageFilter');

const execFileAsync = promisify(execFile);

const args = process.argv.slice(2);

const parseLimit = (value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error('--limit must be a non-negative integer; 0 means all matching records');
  }
  return parsed;
};

const parseConcurrency = (value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error('--concurrency must be a positive integer');
  }
  return parsed;
};

async function main() {
  const shutdownAfter = args.includes('--shutdown');
  const waitUntilUtcMidnight = args.includes('--wait-until-utc-midnight');
  let exitCode = 1;
  let shouldShutdown = false;
  let releaseProgressLock = null;
  let databaseLock = null;

  try {
    if (shutdownAfter && process.platform !== 'win32') {
      throw new Error('--shutdown is only supported on Windows');
    }

    // Parse options
    const options = {
      filter: {},
      lang: null,
      languages: null,
      limit: 0,
      dryRun: args.includes('--dry-run'),
      validate: !args.includes('--no-validate'),
      verbose: true,
      concurrency: 1,
      retryUnresolved: args.includes('--retry-unresolved'),
    };

    // Parse filter
    const filterArg = args.find(arg => arg.startsWith('--filter='));
    if (filterArg) {
      const filterValue = filterArg.split('=')[1];
      options.filter.validationErrors = filterValue;
    }

    const productIdArg = args.find(arg => arg.startsWith('--product-id='));
    if (productIdArg) {
      options.filter.entityId = parseProductId(productIdArg.slice('--product-id='.length));
    }

    // Parse language
    const langArg = args.find(arg => arg.startsWith('--lang='));
    const langsArg = args.find(arg => arg.startsWith('--langs='));
    if (langArg && langsArg) {
      throw new Error('--lang and --langs cannot be used together');
    }
    if (langArg) {
      options.lang = langArg.split('=').slice(1).join('=');
    }
    if (langsArg) {
      options.languages = parseRetranslateLanguages(langsArg.split('=').slice(1).join('='));
      if (!options.filter.entityId) {
        throw new Error('--langs can only be used with --product-id');
      }
    }

    // Parse limit
    const limitArg = args.find(arg => arg.startsWith('--limit='));
    if (limitArg) {
      options.limit = parseLimit(limitArg.split('=').slice(1).join('='));
    }

    const concurrencyArg = args.find(arg => arg.startsWith('--concurrency='));
    if (concurrencyArg) {
      options.concurrency = parseConcurrency(concurrencyArg.split('=').slice(1).join('='));
    }

    if (!process.env.MONGO_URI) {
      throw new Error('MONGO_URI is not set. Add it to .env or the PowerShell environment before running retranslate.');
    }

    options.checkpointScope = getDatabaseScope(process.env.MONGO_URI);
    const resetProgress = args.includes('--reset-progress');
    if ((resetProgress || options.retryUnresolved) && options.dryRun) {
      throw new Error('--reset-progress and --retry-unresolved cannot be combined with --dry-run');
    }
    if (resetProgress && options.retryUnresolved) {
      throw new Error('--reset-progress cannot be combined with --retry-unresolved');
    }
    if (resetProgress && (options.lang || options.languages)) {
      throw new Error('--reset-progress cannot be combined with --lang or --langs because checkpoint progress is shared across languages');
    }
    if (options.retryUnresolved && options.lang && !options.filter.entityId) {
      throw new Error('--retry-unresolved can only be combined with --lang when --product-id is also set');
    }
    if (options.retryUnresolved && options.filter.entityId && !options.lang && !options.languages) {
      throw new Error('--retry-unresolved with --product-id requires --lang or --langs');
    }
    if (options.retryUnresolved && options.languages && !options.filter.entityId) {
      throw new Error('--retry-unresolved with --langs requires --product-id');
    }
    if (options.retryUnresolved && options.limit > 0 && !options.filter.entityId) {
      throw new Error('--retry-unresolved can only be combined with --limit when --product-id is also set');
    }
    if (!options.dryRun) {
      releaseProgressLock = acquireProgressLock();
      if (resetProgress) {
        removeCheckpoint(options);
        console.log('Retranslation checkpoint cleared. Starting from the beginning.');
      }
      options.checkpoint = openCheckpoint(options);
    }

    if (waitUntilUtcMidnight) {
      const now = new Date();
      const waitMs = getMillisecondsUntilNextUtcMidnight(now);
      if (waitMs > 0) {
        const startsAt = new Date(now.getTime() + waitMs).toISOString();
        console.log(`Waiting until ${startsAt} (00:00 UTC) before starting retranslation...`);
        await new Promise(resolve => setTimeout(resolve, waitMs));
      } else {
        console.log('00:00 UTC reached; starting retranslation now.');
      }
    }

    // Connect to MongoDB
    console.log(`${CLI_SYMBOLS.connection} Connecting to MongoDB...`);
    await mongoose.connect(process.env.MONGO_URI);
    databaseLock = await acquireDatabaseLock(getRetranslationLockKey(options.checkpointScope));
    if (resetProgress) {
      await removeDurableCheckpoint(options);
    }
    await hydrateCheckpoint(options.checkpoint);
    if (options.checkpoint) {
      console.log(
        `Restored ${options.checkpoint.completed.size} checkpoint entries `
        + `(${options.checkpoint.durableCompletedCount} stored in MongoDB).`,
      );
      if (options.retryUnresolved) {
        const languagesToRetry = options.languages || [options.lang];
        let retryCount = 0;
        for (const lang of languagesToRetry) {
          retryCount += await clearUnfixedCheckpointEntries(options.checkpoint, {
            lang,
            filter: options.filter,
          });
        }
        console.log(`Cleared ${retryCount} unresolved completed item(s) for an explicit retry.`);
      }
    }
    options.renewDatabaseLock = databaseLock.renew;
    console.log(`${CLI_SYMBOLS.success} Connected to MongoDB\n`);

    // Run retranslation
    const languagesToRun = options.languages || [options.lang];
    const results = [];
    for (const lang of languagesToRun) {
      results.push(await retranslateSeeder.retranslate({ ...options, lang }));
    }
    const result = {
      success: results.every(({ success }) => success),
      dryRun: options.dryRun,
      stats: {
        quotaExceededCount: results.reduce((total, { stats }) => total + stats.quotaExceededCount, 0),
        remainingCount: results.reduce((total, { stats }) => total + stats.remainingCount, 0),
      },
    };

    if (result.success) {
      console.log(`\n${CLI_SYMBOLS.success} Retranslation completed successfully!`);
      exitCode = 0;
      shouldShutdown = shutdownAfter;
    } else if (result.dryRun) {
      console.log(`\n${CLI_SYMBOLS.list} Dry-run completed. Use without --dry-run to actually retranslate.`);
      exitCode = 0;
    } else {
      if (result.stats.quotaExceededCount > 0) {
        console.error(
          `${CLI_SYMBOLS.error} Cloudflare rate limit/quota reached. ${result.stats.remainingCount} translation(s) remain for the next run.`
        );
      }
      console.log(`\n${CLI_SYMBOLS.warning} Retranslation completed with some issues.`);
      exitCode = 1;
    }
  } catch (error) {
    console.error(`\n${CLI_SYMBOLS.error} Retranslation failed:`, error.message);
    exitCode = 1;
  } finally {
    try {
      await databaseLock?.release();
      await mongoose.connection.close();
    } finally {
      releaseProgressLock?.();
    }
  }

  if (shouldShutdown) {
    try {
      await execFileAsync('shutdown.exe', ['/s', '/t', '60']);
      console.log('Windows shutdown scheduled in 60 seconds. Cancel with: shutdown /a');
    } catch (error) {
      console.error('Could not schedule Windows shutdown:', error.message);
      exitCode = 1;
    }
  }

  process.exitCode = exitCode;
}

main();
