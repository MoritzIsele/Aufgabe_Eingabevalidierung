'use strict';

const crypto = require('crypto');
const config = require('../config');
const { AppError } = require('../errors');

// Einfache API-Key-Prüfung über Header "x-api-key" (zeitkonstanter Vergleich)
module.exports = function apiKeyAuth(req, res, next) {
  if (!config.apiKey) return next(); // Auth deaktiviert, wenn kein Key gesetzt
  const provided = Buffer.from(String(req.get('x-api-key') || ''));
  const expected = Buffer.from(config.apiKey);
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Fehlender oder ungültiger API-Key (Header x-api-key)'));
  }
  return next();
};
