'use strict';

const crypto = require('crypto');
const path = require('path');
const config = require('../config');
const { AppError } = require('../errors');
const { validateDataset, formatAjvErrors } = require('../validation/ajv');
const fileType = require('./fileType');
const clamav = require('./clamav');
const storage = require('./storage');

/**
 * Kern-Pipeline (unabhängig von Express):
 *  1. Ajv-Validierung der Metadaten
 *  2. Pro Datei: Formatprüfung (Magic Bytes) + Virenscan (ClamAV)
 *  3. Nur wenn ALLE Dateien sauber und gültig sind: persistent speichern
 *  4. Temp-Dateien werden in jedem Fall entfernt
 *
 * files: [{ tempPath, originalName, declaredMime, size }]
 */
async function processUpload({ metadata, files }, deps = { clamav, storage, fileType }) {
  const tempPaths = files.map((f) => f.tempPath);
  try {
    // 1. Ajv
    if (!validateDataset(metadata)) {
      throw new AppError(400, 'METADATA_INVALID', 'Metadaten entsprechen nicht dem JSON-Schema',
        formatAjvErrors(validateDataset.errors));
    }

    // 2. Format + Virenscan
    const results = [];
    for (const f of files) {
      const type = await deps.fileType.validateFileType(f.tempPath, f.declaredMime, f.originalName);
      let scan;
      try {
        scan = await deps.clamav.scanFile(config.clamav, f.tempPath);
      } catch (err) {
        // Fail-closed: ohne Scan wird nichts angenommen
        throw new AppError(503, 'SCANNER_UNAVAILABLE', `Virenprüfung nicht möglich: ${err.message}`);
      }
      results.push({
        originalName: f.originalName,
        declaredMime: f.declaredMime,
        size: f.size,
        formatValid: type.valid,
        detectedMime: type.detectedMime,
        formatError: type.reason,
        infected: scan.isInfected,
        viruses: scan.viruses,
      });
    }

    const infected = results.filter((r) => r.infected);
    if (infected.length) {
      console.warn(`[MALWARE] abgelehnt: ${infected.map((r) => `${r.originalName} (${r.viruses.join(', ')})`).join('; ')}`);
      throw new AppError(422, 'MALWARE_DETECTED', 'Mindestens eine Datei ist infiziert. Alle Dateien wurden gelöscht.', results);
    }
    const invalid = results.filter((r) => !r.formatValid);
    if (invalid.length) {
      throw new AppError(415, 'INVALID_FILE_TYPE', 'Mindestens eine Datei hat ein ungültiges Format. Alle Dateien wurden gelöscht.', results);
    }

    // 3. Persistieren
    const engine = await deps.clamav.version(config.clamav).catch(() => 'ClamAV');
    const scannedAt = new Date().toISOString();
    const recordId = crypto.randomUUID();
    const stored = [];
    const recordFiles = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const r = results[i];
      const fileId = crypto.randomUUID();
      const storedName = `${fileId}.${deps.fileType.extensionFor(r.detectedMime)}`;
      recordFiles.push({
        fileId,
        originalName: path.basename(f.originalName),
        storedName,
        mimeType: r.detectedMime,
        size: f.size,
        sha256: await deps.storage.sha256(f.tempPath),
        scan: { engine, result: 'OK', scannedAt },
      });
      stored.push({ tempPath: f.tempPath, storedName });
    }

    const record = { id: recordId, createdAt: new Date().toISOString(), metadata, files: recordFiles };
    await deps.storage.persistRecord(record, stored);
    return record;
  } finally {
    // 4. Aufräumen (bereits verschobene Dateien existieren nicht mehr -> ENOENT wird ignoriert)
    await deps.storage.removeFiles(tempPaths);
  }
}

module.exports = { processUpload };
