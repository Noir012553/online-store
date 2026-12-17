const { getMessage } = require('../i18n/messages');

const sendApiError = (res, req, statusCode, code, messageKey = 'common.error_request_title', params = {}) => {
  const message = getMessage(req.lang || req.query?.lang || req.body?.lang, messageKey, params);
  return res.status(statusCode).json({
    success: false,
    code,
    params,
    message,
    error: message,
  });
};

/** Chuyển request không khớp route sang middleware xử lý lỗi toàn cục. */
const notFound = (req, res, next) => {
  console.warn('[ROUTE_NOT_FOUND]', {
    method: req.method,
    path: req.path || (req.originalUrl || req.url).split('?')[0],
  });
  const error = new Error(getMessage(req.lang, 'common.not_found_title'));
  error.errorCode = 'ROUTE_NOT_FOUND';
  error.exposeMessage = true;
  res.status(404);
  next(error);
};

/**
 * Xử lý lỗi toàn cục; response không chứa stack trace.
 * Chi tiết lỗi chỉ được ghi log trong development (trừ lỗi 401 và 403).
 */
const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || err.status || (res.statusCode === 200 ? 500 : res.statusCode);
  const applicationCode = err.errorCode || (typeof err.code === 'string' ? err.code : null);
  let code = applicationCode || 'REQUEST_FAILED';
  let message = applicationCode && err.exposeMessage
    ? err.message
    : getMessage(req.lang, 'common.error_request_title');
  let params = err.params || {};
  const requestPath = (req.originalUrl || req.path || '').split('?')[0];
  const isAuthRequest = req.method === 'POST'
    && ['/api/users/login', '/api/users/logout'].includes(requestPath);

  const isImportUpload = (req.path || req.originalUrl || '').includes('/admin/import-file');
  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 413;
    code = isImportUpload ? 'IMPORT_ZIP_SIZE_INVALID' : 'UPLOAD_FILE_TOO_LARGE';
  } else if (isImportUpload && err.message === 'Only valid .zip files are allowed') {
    statusCode = 400;
    code = 'IMPORT_ZIP_ONLY';
  } else if (err.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_RESOURCE';
    params = { field: Object.keys(err.keyPattern || {})[0] };
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    code = 'VALIDATION_FAILED';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_RESOURCE_ID';
  } else if (err.message?.includes('timed out') || err.message?.includes('timeout')) {
    statusCode = 503;
    code = 'SERVICE_UNAVAILABLE';
    message = getMessage(req.lang, 'common.error_server_desc');
  }

  const diagnosticRequestId = isAuthRequest && statusCode >= 500 ? req.apiRequestId : null;

  if (diagnosticRequestId) {
    const diagnosticCode = typeof err.code === 'string' && /^[A-Z0-9_-]{1,64}$/i.test(err.code)
      ? err.code
      : typeof err.code === 'number' ? String(err.code) : null;
    res.setHeader('X-Request-ID', diagnosticRequestId);
    console.error('[AUTH_REQUEST_FAILED]', {
      requestId: diagnosticRequestId,
      method: req.method,
      path: requestPath,
      statusCode,
      stage: typeof err.authDiagnosticStage === 'string'
        ? err.authDiagnosticStage
        : err.message === 'Not allowed by CORS' ? 'cors_origin_check' : 'middleware',
      errorName: typeof err.name === 'string' ? err.name : 'Error',
      errorCode: diagnosticCode,
    });
  } else if (process.env.NODE_ENV === 'development' && statusCode !== 401 && statusCode !== 403) {
    console.error('[ErrorHandler]', err);
  }

  if (res.headersSent) {
    next(err);
    return;
  }

  res.status(statusCode).json({
    success: false,
    code,
    params,
    message,
    error: message,
    timestamp: new Date().toISOString(),
    ...(diagnosticRequestId ? { requestId: diagnosticRequestId } : {}),
  });
};

module.exports = { notFound, errorHandler, sendApiError };
