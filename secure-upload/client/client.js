#!/usr/bin/env node
'use strict';

/**
 * Client: stellt Dateien + Metadaten als Datensatz zusammen und sendet sie an den Server.
 * Benötigt nur Node.js >= 18 (fetch, FormData, Blob sind eingebaut) – keine npm-Pakete.
 *
 * Beispiele:
 *   node client.js --mode multipart --meta samples/metadata.json samples/test.png samples/test.pdf
 *   node client.js --mode base64    --meta samples/metadata.json samples/test.jpg
 *
 * Optionen:
 *   --url  <url>   Server-URL (Standard: http://10.115.1.49:3000 oder env SERVER_URL)
 *   --key  <key>   API-Key    (Standard: env API_KEY)
 *   --mode multipart|base64
 *   --meta <datei> JSON-Datei mit Metadaten
 */
const fs = require('fs');
const path = require('path');

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.pdf': 'application/pdf' };

function parseArgs(argv) {
  const opts = { url: process.env.SERVER_URL || 'http://10.115.1.49:3000', key: process.env.API_KEY || '', mode: 'multipart', meta: null, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') opts.url = argv[++i];
    else if (a === '--key') opts.key = argv[++i];
    else if (a === '--mode') opts.mode = argv[++i];
    else if (a === '--meta') opts.meta = argv[++i];
    else opts.files.push(a);
  }
  return opts;
}

function buildMultipart(metadata, files) {
  const form = new FormData();
  form.append('metadata', JSON.stringify(metadata));
  for (const f of files) {
    form.append('files', new Blob([fs.readFileSync(f)], { type: MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' }), path.basename(f));
  }
  return { body: form, headers: {} }; // Content-Type inkl. Boundary setzt fetch selbst
}

function buildBase64(metadata, files) {
  const payload = {
    metadata,
    files: files.map((f) => ({
      filename: path.basename(f),
      mimeType: MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
      data: fs.readFileSync(f).toString('base64'),
    })),
  };
  return { body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.meta || opts.files.length === 0) {
    console.error('Aufruf: node client.js [--url URL] [--key KEY] [--mode multipart|base64] --meta metadata.json datei1 [datei2 ...]');
    process.exit(2);
  }
  const metadata = JSON.parse(fs.readFileSync(opts.meta, 'utf8'));
  const { body, headers } = opts.mode === 'base64' ? buildBase64(metadata, opts.files) : buildMultipart(metadata, opts.files);
  if (opts.key) headers['x-api-key'] = opts.key;

  const res = await fetch(`${opts.url.replace(/\/$/, '')}/api/uploads`, { method: 'POST', headers, body });
  const text = await res.text();
  console.log(`HTTP ${res.status}`);
  try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
  process.exit(res.ok ? 0 : 1);
}

main().catch((err) => {
  console.error('Fehler:', err.message);
  process.exit(1);
});
