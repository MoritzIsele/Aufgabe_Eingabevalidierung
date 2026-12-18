'use strict';

const multer = require('multer');
const config = require('../config');
const { AppError } = require('../errors');

// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(err, req, res, next) {
  let e = err;

  if (err instanceof multer.MulterError) {
    const map = {
      LIMIT_FILE_SIZE: [413, `Datei zu groß (max. ${config.maxFileSize} Bytes)`],
      LIMIT_FILE_COUNT: [400, `Zu viele Dateien (max. ${config.maxFiles})`],
      LIMIT_UNEXPECTED_FILE: [400, `Unerwartetes Dateifeld "${err.field}" – Dateien bitte im Feld "files" senden (max. ${config.maxFiles})`],
    };
    const [status, message] = map[err.code] || [400, err.message];
    e = new AppError(status, err.code, message);
  } else if (err.type === 'entity.parse.failed') {
    e = new AppError(400, 'INVALID_JSON', 'Request-Body ist kein gültiges JSON');
  } else if (err.type === 'entity.too.large') {
    e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request-Body zu groß');
  } else if (!(err instanceof AppError)) {
    console.error(err);
    e = new AppError(500, 'INTERNAL_ERROR', 'Interner Serverfehler');
  }

  res.status(e.status).json({
    status: 'rejected',
    error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) },
  });
};
