'use strict';

const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const storage = require('./services/storage');
const clamav = require('./services/clamav');
const apiKeyAuth = require('./middleware/auth');
const errorHandler = require('./middleware/errorHandler');
const uploadRoutes = require('./routes/uploads');
const { AppError } = require('./errors');

const app = express();
app.disable('x-powered-by');
app.use(helmet());

// Request-Log
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start} ms)`));
  next();
});

// Liveness (für Docker-Healthcheck des Servers)
app.get('/api/health/live', (req, res) => res.json({ status: 'up' }));

// Readiness inkl. ClamAV-Verbindung
app.get('/api/health', async (req, res) => {
  try {
    const pong = await clamav.ping(config.clamav);
    const ver = await clamav.version(config.clamav);
    res.json({ status: 'ok', clamav: { reachable: pong === 'PONG', version: ver } });
  } catch (err) {
    res.status(503).json({ status: 'degraded', clamav: { reachable: false, error: err.message } });
  }
});

app.use('/api', apiKeyAuth, uploadRoutes);

app.use((req, res, next) => next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} existiert nicht`)));
app.use(errorHandler);

async function start() {
  await storage.init();
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`Upload-Server läuft auf Port ${config.port} (ClamAV: ${config.clamav.host}:${config.clamav.port})`);
    if (!config.apiKey) console.warn('WARNUNG: API_KEY nicht gesetzt – Authentifizierung ist deaktiviert!');
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Start fehlgeschlagen:', err);
    process.exit(1);
  });
}

module.exports = app;
