'use strict';

// Joi: Validierung der HTTP-Anfrage (Struktur, Felder, Limits)
const Joi = require('joi');
const config = require('../config');
const { ALLOWED_MIME_TYPES } = require('../services/fileType');

// Keine Pfadtrenner/Steuerzeichen, nur erlaubte Endungen
const filename = Joi.string()
  .max(255)
  .pattern(/^[^\\/:*?"<>|\x00-\x1f]+\.(jpe?g|png|pdf)$/i)
  .messages({ 'string.pattern.base': 'Dateiname ungültig oder Endung nicht erlaubt (jpg, jpeg, png, pdf)' });

const mimeType = Joi.string().valid(...ALLOWED_MIME_TYPES);

// multipart/form-data (Multer-Objekte)
const multipartRequestSchema = Joi.object({
  body: Joi.object({
    metadata: Joi.string().max(100000).required(),
  }).required(),
  files: Joi.array()
    .items(
      Joi.object({
        fieldname: Joi.string().valid('files').required(),
        originalname: filename.required(),
        mimetype: mimeType.required(),
        size: Joi.number().integer().min(1).max(config.maxFileSize).required(),
      }).unknown(true),
    )
    .min(1)
    .max(config.maxFiles)
    .required()
    .messages({ 'array.min': 'Mindestens eine Datei im Feld "files" erforderlich' }),
});

// application/json mit Base64-Payload
const base64MaxLength = Math.ceil(config.maxFileSize / 3) * 4;
const jsonRequestSchema = Joi.object({
  metadata: Joi.object().required(),
  files: Joi.array()
    .items(
      Joi.object({
        filename: filename.required(),
        mimeType: mimeType.required(),
        data: Joi.string().base64({ paddingRequired: true }).max(base64MaxLength).required(),
      }),
    )
    .min(1)
    .max(config.maxFiles)
    .required(),
});

function formatJoiErrors(error) {
  return error.details.map((d) => ({ path: d.path.join('.'), message: d.message }));
}

module.exports = { multipartRequestSchema, jsonRequestSchema, formatJoiErrors };
