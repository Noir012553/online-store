const { getActiveLangCodes } = require('../config/languageInventory');

const parseRetranslateLanguages = value => {
  const languages = value.split(',').map(language => language.trim());
  const supportedLanguages = new Set(getActiveLangCodes());

  if (!value.trim() || languages.some(language => !language || !supportedLanguages.has(language))) {
    throw new Error(`--langs must be a comma-separated list of supported locales: ${[...supportedLanguages].join(', ')}`);
  }
  if (new Set(languages).size !== languages.length) {
    throw new Error('--langs cannot contain duplicate locales');
  }

  return languages;
};

module.exports = { parseRetranslateLanguages };
