// Test der Kern-Pipeline mit Mock-clamd. Aufruf (nach 'cd server && npm install'): node test/pipeline.test.js
const net = require('net'); const fs = require('fs'); const os = require('os'); const path = require('path'); const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'su-'));
process.env.TEMP_DIR = path.join(tmp, 'temp'); process.env.DATA_DIR = path.join(tmp, 'data');
process.env.CLAMAV_HOST = '127.0.0.1'; process.env.CLAMAV_PORT = '13310'; process.env.CLAMAV_TIMEOUT = '3000';
const SRC = path.join(__dirname, '../server/src/');
const SAMPLES = path.join(__dirname, '../client/samples/');
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

let streamsReceived = 0;
const mock = net.createServer((sock) => {
  let buf = Buffer.alloc(0), cmd = null, payload = [];
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    if (!cmd) { const i = buf.indexOf(0); if (i < 0) return; cmd = buf.subarray(0, i).toString(); buf = buf.subarray(i + 1);
      if (cmd === 'zPING') return sock.end('PONG\0'); if (cmd === 'zVERSION') return sock.end('ClamAV 1.5.0/MOCK\0'); }
    while (buf.length >= 4) { const len = buf.readUInt32BE(0);
      if (len === 0) { const data = Buffer.concat(payload).toString('latin1'); streamsReceived++;
        return sock.end(data.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0'); }
      if (buf.length < 4 + len) return; payload.push(buf.subarray(4, 4 + len)); buf = buf.subarray(4 + len); }
  });
});

(async () => {
  await new Promise((r) => mock.listen(13310, '127.0.0.1', r));
  const storage = require(SRC + 'services/storage'); const clamav = require(SRC + 'services/clamav');
  const { processUpload } = require(SRC + 'services/uploadService'); const fileType = require(SRC + 'services/fileType');
  await storage.init();
  const meta = JSON.parse(fs.readFileSync(SAMPLES + 'metadata.json'));
  const stage = (name, content) => { const p = path.join(process.env.TEMP_DIR, Math.random().toString(36).slice(2) + '.upload'); fs.writeFileSync(p, content ?? fs.readFileSync(SAMPLES + name)); return p; };
  const ok = (m) => console.log('  ✔ ' + m);
  const expectErr = async (fn, status, code) => { try { await fn(); assert.fail('kein Fehler'); } catch (e) { assert.strictEqual(e.status, status, e.message); assert.strictEqual(e.code, code); return e; } };
  const tempEmpty = () => fs.readdirSync(process.env.TEMP_DIR).length === 0;

  console.log('ClamAV-Client');
  assert.strictEqual(await clamav.ping({ host: '127.0.0.1', port: 13310, timeout: 2000 }), 'PONG'); ok('PING -> PONG');
  const big = stage(null, Buffer.alloc(300 * 1024, 7)); // mehrere 64KB-Chunks
  assert.strictEqual((await clamav.scanFile({ host: '127.0.0.1', port: 13310, timeout: 2000 }, big)).isInfected, false); fs.unlinkSync(big); ok('INSTREAM mit 300 KB (mehrere Chunks) -> OK');
  assert.throws(() => clamav.parseScanResponse('INSTREAM size limit exceeded. ERROR')); ok('Fehlerantwort wird als Fehler erkannt');

  console.log('Magic Bytes');
  for (const [f, m] of [['test.png', 'image/png'], ['test.jpg', 'image/jpeg'], ['test.pdf', 'application/pdf']]) {
    const p = stage(f); assert.ok((await fileType.validateFileType(p, m, f)).valid); fs.unlinkSync(p); ok(`${f} gültig`); }
  let p = stage('fake.pdf'); assert.ok(!(await fileType.validateFileType(p, 'application/pdf', 'fake.pdf')).valid); fs.unlinkSync(p); ok('fake.pdf abgelehnt');
  p = stage('test.png'); assert.ok(!(await fileType.validateFileType(p, 'image/png', 'test.jpg')).valid); fs.unlinkSync(p); ok('falsche Endung abgelehnt');

  console.log('Pipeline');
  const rec = await processUpload({ metadata: meta, files: [
    { tempPath: stage('test.png'), originalName: 'test.png', declaredMime: 'image/png', size: 1 },
    { tempPath: stage('test.pdf'), originalName: 'test.pdf', declaredMime: 'application/pdf', size: 1 } ] });
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'records', rec.id + '.json')));
  assert.strictEqual(saved.files.length, 2); assert.ok(fs.existsSync(storage.storedFilePath(saved.files[0].storedName)));
  assert.strictEqual(saved.files[0].sha256, require('crypto').createHash('sha256').update(fs.readFileSync(SAMPLES + 'test.png')).digest('hex'));
  assert.ok(tempEmpty()); ok('gültiger Datensatz gespeichert (JSON + Dateien, SHA-256 korrekt, Temp leer)');

  const nameOnly = await processUpload({ metadata: { firstName: 'Anna', lastName: 'Ohnedatei' }, files: [] });
  assert.strictEqual(nameOnly.files.length, 0);
  assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, 'records', nameOnly.id + '.json'))); ok('nur Name, ohne Dateien -> gespeichert');

  const before = fs.readdirSync(path.join(process.env.DATA_DIR, 'files')).length;
  let e = await expectErr(() => processUpload({ metadata: meta, files: [
    { tempPath: stage('test.png'), originalName: 'test.png', declaredMime: 'image/png', size: 1 },
    { tempPath: stage(null, EICAR), originalName: 'eicar.pdf', declaredMime: 'application/pdf', size: 68 } ] }), 422, 'MALWARE_DETECTED');
  assert.strictEqual(e.details[1].viruses[0], 'Eicar-Test-Signature'); assert.ok(tempEmpty());
  assert.strictEqual(fs.readdirSync(path.join(process.env.DATA_DIR, 'files')).length, before); ok('EICAR -> 422, alle Dateien gelöscht, nichts persistiert');

  await expectErr(() => processUpload({ metadata: meta, files: [{ tempPath: stage('fake.pdf'), originalName: 'fake.pdf', declaredMime: 'application/pdf', size: 1 }] }), 415, 'INVALID_FILE_TYPE');
  assert.ok(tempEmpty()); ok('fake.pdf -> 415, gelöscht');

  e = await expectErr(() => processUpload({ metadata: { title: '', category: 'x', author: { name: 'A', email: 'a@b.c' }, extra: 1 }, files: [{ tempPath: stage('test.png'), originalName: 'test.png', declaredMime: 'image/png', size: 1 }] }), 400, 'METADATA_INVALID');
  assert.ok(e.details.length >= 3); assert.ok(tempEmpty()); ok(`ungültige Metadaten -> 400 (${e.details.length} Ajv-Fehler), gelöscht`);

  mock.close(); await new Promise((r) => setTimeout(r, 50));
  await expectErr(() => processUpload({ metadata: meta, files: [{ tempPath: stage('test.png'), originalName: 'test.png', declaredMime: 'image/png', size: 1 }] }), 503, 'SCANNER_UNAVAILABLE');
  assert.ok(tempEmpty()); ok('ClamAV nicht erreichbar -> 503 (fail-closed), gelöscht');

  assert.strictEqual((await storage.listRecords()).length, 2); assert.strictEqual(await storage.getRecord('../../etc/passwd'), null); ok('listRecords / Path-Traversal-Schutz');
  console.log(`\nALLE TESTS BESTANDEN (${streamsReceived} INSTREAM-Scans)`);
})().catch((e) => { console.error('TEST FEHLGESCHLAGEN:', e); process.exit(1); });
