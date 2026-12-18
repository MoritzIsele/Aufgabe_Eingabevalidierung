'use strict';

// Minimaler clamd-Client über TCP 3310 (Protokoll: zINSTREAM / zPING / zVERSION)
const net = require('net');
const fs = require('fs');

function sendCommand({ host, port, timeout }, command) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let data = '';
    let done = false;
    const finish = (err, result) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(result);
    };
    socket.setTimeout(timeout, () => finish(new Error(`ClamAV-Timeout bei ${command}`)));
    socket.on('error', finish);
    socket.on('connect', () => socket.write(`z${command}\0`));
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.includes('\0')) finish(null, data.replace(/\0/g, '').trim());
    });
    socket.on('end', () => finish(null, data.replace(/\0/g, '').trim()));
  });
}

function parseScanResponse(raw) {
  const response = raw.replace(/\0/g, '').trim();
  if (/^stream: OK$/.test(response)) {
    return { isInfected: false, viruses: [], raw: response };
  }
  const found = response.match(/^stream: (.+) FOUND$/);
  if (found) {
    return { isInfected: true, viruses: [found[1]], raw: response };
  }
  // z. B. "INSTREAM size limit exceeded. ERROR"
  throw new Error(`Unerwartete ClamAV-Antwort: ${response || '(leer)'}`);
}

/**
 * Streamt eine Datei per INSTREAM an clamd.
 * Format: "zINSTREAM\0", dann Blöcke [4 Byte Länge (Big Endian)][Daten], Abschluss mit 4 Null-Bytes.
 */
function scanFile({ host, port, timeout }, filePath) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let response = '';
    let done = false;
    let stream;

    const finish = (err, result) => {
      if (done) return;
      done = true;
      if (stream) stream.destroy();
      socket.destroy();
      if (err) reject(err);
      else resolve(result);
    };
    const tryParse = () => {
      try {
        finish(null, parseScanResponse(response));
      } catch (e) {
        finish(e);
      }
    };

    socket.setTimeout(timeout, () => finish(new Error('ClamAV-Timeout beim Scannen')));
    socket.on('error', finish);
    socket.on('data', (chunk) => {
      response += chunk.toString('utf8');
      if (response.includes('\0')) tryParse();
    });
    socket.on('end', tryParse);

    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      stream = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
      stream.on('data', (chunk) => {
        const size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.length, 0);
        if (!socket.write(Buffer.concat([size, chunk]))) {
          stream.pause();
          socket.once('drain', () => stream.resume());
        }
      });
      stream.on('end', () => socket.write(Buffer.alloc(4))); // Ende-Markierung
      stream.on('error', finish);
    });
  });
}

const ping = (cfg) => sendCommand(cfg, 'PING');
const version = (cfg) => sendCommand(cfg, 'VERSION');

module.exports = { scanFile, ping, version, parseScanResponse };
