'use strict';

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const config = require('../config');
const { AppError } = require('../errors');
const { multipartRequestSchema, jsonRequestSchema, formatJoiErrors } = require('../validation/joiSchemas');
const { processUpload } = require('../services/uploadService');
const storage = require('../services/storage');

const router = express.Router();

// Multer: Dateien landen mit zufälligem Namen im Temp-Verzeichnis (Quarantäne)
const upload = multer({
  storage: multer.diskStorage({
    destination: config.tempDir,
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.upload`),
  }),
  limits: { fileSize: config.maxFileSize, files: config.maxFiles, fields: 5, fieldSize: 100 * 1024 },
});

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Middleware-Kette nacheinander ausführen
const chain = (...mws) => (req, res, next) => {
  let i = 0;
  const step = (err) => {
    if (err) return next(err);
    const mw = mws[i++];
    if (!mw) return next();
    try { return mw(req, res, step); } catch (e) { return next(e); }
  };
  step();
};

// ---- Variante A: multipart/form-data ----
const handleMultipart = asyncHandler(async (req, res) => {
  const uploaded = req.files || [];
  try {
    const { error } = multipartRequestSchema.validate({ body: { ...req.body }, files: uploaded }, { abortEarly: false });
    if (error) throw new AppError(400, 'REQUEST_INVALID', 'Anfrage ungültig (Joi)', formatJoiErrors(error));

    let metadata;
    try {
      metadata = JSON.parse(req.body.metadata);
    } catch {
      throw new AppError(400, 'METADATA_NOT_JSON', 'Feld "metadata" enthält kein gültiges JSON');
    }

    const record = await processUpload({
      metadata,
      files: uploaded.map((f) => ({ tempPath: f.path, originalName: f.originalname, declaredMime: f.mimetype, size: f.size })),
    });
    res.status(201).json({ status: 'accepted', record });
  } catch (err) {
    await storage.removeFiles(uploaded.map((f) => f.path));
    throw err;
  }
});

// ---- Variante B: application/json mit Base64 ----
const handleJson = asyncHandler(async (req, res) => {
  const { error, value } = jsonRequestSchema.validate(req.body, { abortEarly: false });
  if (error) throw new AppError(400, 'REQUEST_INVALID', 'Anfrage ungültig (Joi)', formatJoiErrors(error));

  const tempPaths = [];
  try {
    const files = [];
    for (const f of value.files) {
      const buf = Buffer.from(f.data, 'base64');
      if (buf.length === 0 || buf.length > config.maxFileSize) {
        throw new AppError(413, 'LIMIT_FILE_SIZE', `Datei ${f.filename}: Größe ungültig (1..${config.maxFileSize} Bytes)`);
      }
      const tempPath = path.join(config.tempDir, `${crypto.randomUUID()}.upload`);
      await fs.writeFile(tempPath, buf, { flag: 'wx' });
      tempPaths.push(tempPath);
      files.push({ tempPath, originalName: f.filename, declaredMime: f.mimeType, size: buf.length });
    }
    const record = await processUpload({ metadata: value.metadata, files });
    res.status(201).json({ status: 'accepted', record });
  } catch (err) {
    await storage.removeFiles(tempPaths);
    throw err;
  }
});

const multipartChain = chain(upload.array('files', config.maxFiles), handleMultipart);
const jsonChain = chain(express.json({ limit: Math.ceil(config.maxFileSize * config.maxFiles * 1.4) + 200000 }), handleJson);

// POST /api/uploads – akzeptiert beide Formate
router.post('/uploads', (req, res, next) => {
  if (req.is('multipart/form-data')) return multipartChain(req, res, next);
  if (req.is('application/json')) return jsonChain(req, res, next);
  return next(new AppError(415, 'UNSUPPORTED_CONTENT_TYPE', 'Nur multipart/form-data oder application/json erlaubt'));
});

// GET /api/records – Liste aller Datensätze
router.get('/records', asyncHandler(async (req, res) => {
  res.json({ records: await storage.listRecords() });
}));

// GET /api/records/:id – einzelner Datensatz
router.get('/records/:id', asyncHandler(async (req, res) => {
  const record = await storage.getRecord(req.params.id);
  if (!record) throw new AppError(404, 'NOT_FOUND', 'Datensatz nicht gefunden');
  res.json(record);
}));

// GET /api/records/:id/files/:fileId – Datei herunterladen
router.get('/records/:id/files/:fileId', asyncHandler(async (req, res) => {
  const record = await storage.getRecord(req.params.id);
  const file = record && record.files.find((f) => f.fileId === req.params.fileId);
  if (!file) throw new AppError(404, 'NOT_FOUND', 'Datei nicht gefunden');
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(file.mimeType);
  res.download(storage.storedFilePath(file.storedName), file.originalName);
}));

module.exports = router;
