const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRetranslateLanguages } = require('../utils/retranslateLanguageFilter');

test('parses active locales in the requested order', () => {
  assert.deepEqual(parseRetranslateLanguages('pt, fr,sv'), ['pt', 'fr', 'sv']);
});

test('rejects empty and unsupported locales', () => {
  assert.throws(() => parseRetranslateLanguages(''), /comma-separated list of supported locales/);
  assert.throws(() => parseRetranslateLanguages('pt,xx'), /comma-separated list of supported locales/);
  assert.throws(() => parseRetranslateLanguages('pt,,fr'), /comma-separated list of supported locales/);
});

test('rejects duplicate locales', () => {
  assert.throws(() => parseRetranslateLanguages('fr,fr'), /cannot contain duplicate locales/);
});
