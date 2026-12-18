'use strict';

// Zentrale Konfiguration – alle Werte per Umgebungsvariable überschreibbar.
const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};

module.exports = {
  port: toInt(process.env.PORT, 3000),
  apiKey: (process.env.API_KEY || '').trim(),

  // Temporärer Speicher (Quarantäne) und persistenter Speicher
  tempDir: process.env.TEMP_DIR || '/tmp/uploads',
  dataDir: process.env.DATA_DIR || '/data',

  // Limits
  maxFileSize: toInt(process.env.MAX_FILE_SIZE, 10 * 1024 * 1024), // 10 MB
  maxFiles: toInt(process.env.MAX_FILES, 5),

  clamav: {
    host: process.env.CLAMAV_HOST || 'clamav',
    port: toInt(process.env.CLAMAV_PORT, 3310),
    timeout: toInt(process.env.CLAMAV_TIMEOUT, 60000),
  },
};
