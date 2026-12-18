'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

const filesDir = () => path.join(config.dataDir, 'files');
const recordsDir = () => path.join(config.dataDir, 'records');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function init() {
  await fs.mkdir(config.tempDir, { recursive: true });
  await fs.mkdir(filesDir(), { recursive: true });
  await fs.mkdir(recordsDir(), { recursive: true });
}

async function sha256(filePath) {
  const hash = crypto.createHash('sha256');
  const fh = await fs.open(filePath, 'r');
  try {
    for await (const chunk of fh.createReadStream()) hash.update(chunk);
  } finally {
    await fh.close().catch(() => {});
  }
  return hash.digest('hex');
}

// Verschieben – mit Fallback, falls Temp und Daten auf verschiedenen Volumes liegen (EXDEV)
async function moveFile(src, dest) {
  try {
    await fs.rename(src, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(src, dest);
    await fs.unlink(src);
  }
}

async function removeFiles(paths) {
  await Promise.all(
    paths.filter(Boolean).map((p) => fs.unlink(p).catch((e) => {
      if (e.code !== 'ENOENT') console.error(`Konnte ${p} nicht löschen:`, e.message);
    })),
  );
}

/**
 * Speichert Dateien + JSON-Datensatz. Bei Fehlern werden bereits verschobene Dateien wieder entfernt.
 * files: [{ tempPath, storedName }]
 */
async function persistRecord(record, files) {
  const moved = [];
  try {
    for (const f of files) {
      const dest = path.join(filesDir(), f.storedName);
      await moveFile(f.tempPath, dest);
      moved.push(dest);
    }
    const target = path.join(recordsDir(), `${record.id}.json`);
    const tmp = `${target}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), { flag: 'wx' });
    await fs.rename(tmp, target); // atomar
  } catch (err) {
    await removeFiles(moved);
    throw err;
  }
}

async function getRecord(id) {
  if (!UUID_RE.test(id)) return null;
  try {
    return JSON.parse(await fs.readFile(path.join(recordsDir(), `${id}.json`), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

async function listRecords() {
  const names = (await fs.readdir(recordsDir())).filter((n) => n.endsWith('.json'));
  const records = await Promise.all(names.map((n) => getRecord(n.slice(0, -5))));
  return records
    .filter(Boolean)
    .map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      name: r.metadata.firstName ? `${r.metadata.firstName} ${r.metadata.lastName}` : r.metadata.title || '',
      fileCount: r.files.length,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const storedFilePath = (storedName) => path.join(filesDir(), path.basename(storedName));

module.exports = { init, sha256, persistRecord, removeFiles, getRecord, listRecords, storedFilePath, UUID_RE };
