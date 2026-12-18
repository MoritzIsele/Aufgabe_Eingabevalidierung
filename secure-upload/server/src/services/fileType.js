'use strict';

const fs = require('fs/promises');
const path = require('path');

// Magic Bytes der erlaubten Formate
const SIGNATURES = [
  { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'], bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', extensions: ['png'], bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'application/pdf', extensions: ['pdf'], bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // "%PDF-"
];

const ALLOWED_MIME_TYPES = SIGNATURES.map((s) => s.mime);

function detectMime(header) {
  const match = SIGNATURES.find(
    (sig) => header.length >= sig.bytes.length && sig.bytes.every((b, i) => header[i] === b),
  );
  return match ? match.mime : null;
}

async function readHeader(filePath, length = 16) {
  const fh = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * Prüft, ob Inhalt (Magic Bytes), deklarierter MIME-Type und Dateiendung zusammenpassen.
 */
async function validateFileType(filePath, declaredMime, originalName) {
  const header = await readHeader(filePath);
  const detectedMime = detectMime(header);
  const ext = path.extname(originalName || '').slice(1).toLowerCase();

  if (!detectedMime) {
    return { valid: false, detectedMime: null, reason: 'Inhalt ist weder JPG, PNG noch PDF (Magic Bytes unbekannt)' };
  }
  if (detectedMime !== declaredMime) {
    return { valid: false, detectedMime, reason: `Deklarierter MIME-Type ${declaredMime} passt nicht zum Inhalt ${detectedMime}` };
  }
  const sig = SIGNATURES.find((s) => s.mime === detectedMime);
  if (!sig.extensions.includes(ext)) {
    return { valid: false, detectedMime, reason: `Dateiendung .${ext} passt nicht zum Inhalt ${detectedMime}` };
  }
  return { valid: true, detectedMime, reason: null };
}

function extensionFor(mime) {
  return SIGNATURES.find((s) => s.mime === mime).extensions[0];
}

module.exports = { ALLOWED_MIME_TYPES, detectMime, validateFileType, extensionFor };
