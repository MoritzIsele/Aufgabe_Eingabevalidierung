'use strict';

// Web-Client: Vorname, Nachname und Dateien werden als multipart/form-data an /api/uploads gesendet.
// nginx leitet /api/ an den Server weiter und setzt dabei den API-Key (Header x-api-key).
const API = '/api';
const MAX_SHOWN_RECORDS = 20;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };
const guessMime = (name) => MIME[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);

let files = [];

/* ---------------- Dateien ---------------- */
function renderFiles() {
  $('fileList').innerHTML = files.map((f, i) => `
    <li>
      <span class="name" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="meta">${esc(f.type || guessMime(f.name))} · ${fmtSize(f.size)}</span>
      <button type="button" class="icon" data-remove="${i}" aria-label="${esc(f.name)} entfernen">✕</button>
    </li>`).join('');
}
function addFiles(list) {
  for (const f of list) files.push(f);
  renderFiles();
}

$('fileList').addEventListener('click', (e) => {
  const i = e.target.dataset.remove;
  if (i !== undefined) { files.splice(Number(i), 1); renderFiles(); }
});
$('pick').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });

const drop = $('drop');
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileInput').click(); } });
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));

/* ---------------- Senden ---------------- */
$('uploadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('sendBtn');
  btn.disabled = true;
  btn.textContent = 'Wird geprüft …';
  showResult('warn', '<div class="verdict"><strong>Wird geprüft …</strong></div><p>Validierung und Virenscan laufen auf dem Server.</p>');

  try {
    // Absichtlich keine Prüfung im Browser – der Server entscheidet.
    const form = new FormData();
    form.append('metadata', JSON.stringify({ firstName: $('firstName').value.trim(), lastName: $('lastName').value.trim() }));
    for (const f of files) {
      const typed = f.type ? f : new File([f], f.name, { type: guessMime(f.name) });
      form.append('files', typed, f.name);
    }
    const res = await fetch(`${API}/uploads`, { method: 'POST', body: form });
    let data;
    try { data = await res.json(); } catch { data = null; }
    renderResponse(res.status, data);
    if (res.status === 201) loadRecords();
  } catch (err) {
    showResult('warn', `<div class="verdict"><strong>Server nicht erreichbar</strong></div><p>${esc(err.message)}</p>`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Prüfen & hochladen';
  }
});

$('resetBtn').addEventListener('click', () => {
  $('uploadForm').reset();
  files = [];
  renderFiles();
  showResult('empty', '<p>Noch nichts gesendet. Das Ergebnis der Server-Prüfung erscheint hier.</p>');
});

/* ---------------- Ergebnis ---------------- */
const EXPLAIN = {
  REQUEST_INVALID: 'Die Anfrage ist ungültig (z. B. nicht erlaubter Dateityp oder zu viele Dateien).',
  METADATA_INVALID: 'Vorname oder Nachname ist ungültig.',
  METADATA_NOT_JSON: 'Die Metadaten sind kein gültiges JSON.',
  INVALID_FILE_TYPE: 'Mindestens eine Datei ist kein echtes JPG, PNG oder PDF. Alle Dateien wurden gelöscht.',
  MALWARE_DETECTED: 'ClamAV hat Schadsoftware gefunden. Alle Dateien wurden gelöscht.',
  SCANNER_UNAVAILABLE: 'ClamAV ist nicht erreichbar. Ohne Virenprüfung wird nichts angenommen.',
  UNAUTHORIZED: 'Der Client ist nicht berechtigt – API-Key im Client-Container prüfen.',
  LIMIT_FILE_SIZE: 'Eine Datei ist größer als 10 MB.',
  LIMIT_FILE_COUNT: 'Es sind höchstens 5 Dateien erlaubt.',
  LIMIT_UNEXPECTED_FILE: 'Es sind höchstens 5 Dateien erlaubt.',
  PAYLOAD_TOO_LARGE: 'Die Anfrage ist insgesamt zu groß.',
};

// Verständliche Texte für Feldfehler (Joi/Ajv)
const FIELD = { '/firstName': 'Vorname', '/lastName': 'Nachname', files: 'Dateien', '/': 'Metadaten' };
function fieldLabel(path) {
  if (FIELD[path]) return FIELD[path];
  const m = String(path).match(/^files\.(\d+)/);
  return m ? `Datei ${Number(m[1]) + 1}` : path;
}
function fieldMessage(d) {
  const msg = String(d.message || '');
  if (/fewer than 1/.test(msg)) return 'darf nicht leer sein';
  if (/must match pattern/.test(msg)) return 'nur Buchstaben, Leerzeichen, Bindestrich und Apostroph erlaubt';
  if (/more than 50/.test(msg)) return 'höchstens 50 Zeichen';
  if (/must have required property/.test(msg)) return `fehlt (${(d.params && d.params.missingProperty) || ''})`;
  if (/must be one of/.test(msg)) return 'Dateityp nicht erlaubt (nur JPG, PNG, PDF)';
  if (/Dateiname/.test(msg)) return 'Dateiname oder Endung nicht erlaubt (nur .jpg, .jpeg, .png, .pdf)';
  return msg;
}

function showResult(kind, html) {
  const el = $('result');
  el.className = `result ${kind}`;
  el.innerHTML = html;
}

function renderResponse(status, data) {
  if (status === 201 && data && data.record) {
    const r = data.record;
    if (!r.files.length) {
      showResult('ok', `
        <div class="verdict"><strong>✔ Angenommen</strong><span class="code">HTTP 201</span></div>
        <p>Eintrag für <strong>${esc(r.metadata.firstName)} ${esc(r.metadata.lastName)}</strong> wurde geprüft und gespeichert (ohne Dateien).</p>
        <p class="code">ID ${esc(r.id)}</p>`);
      return;
    }
    const rows = r.files.map((f) => `
      <tr>
        <td>${esc(f.originalName)}<div class="code">${esc(f.mimeType)} · ${fmtSize(f.size)}</div></td>
        <td><span class="pill ok">gültig</span></td>
        <td><span class="pill ok">sauber</span></td>
      </tr>`).join('');
    showResult('ok', `
      <div class="verdict"><strong>✔ Angenommen</strong><span class="code">HTTP 201</span></div>
      <p>Upload von <strong>${esc(r.metadata.firstName)} ${esc(r.metadata.lastName)}</strong> wurde geprüft und gespeichert.</p>
      <table><thead><tr><th>Datei</th><th>Format</th><th>Virenscan</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="code">ID ${esc(r.id)} · ${esc(r.files[0] && r.files[0].scan.engine)}</p>`);
    return;
  }

  const err = (data && data.error) || { code: 'UNBEKANNT', message: `Unerwartete Antwort (HTTP ${status})` };
  const details = Array.isArray(err.details) ? err.details : [];
  let detailHtml = '';

  if (details.length && details[0].originalName !== undefined) {
    detailHtml = `<table><thead><tr><th>Datei</th><th>Format</th><th>Virenscan</th></tr></thead><tbody>${details.map((d) => `
      <tr>
        <td>${esc(d.originalName)}</td>
        <td>${d.formatValid ? '<span class="pill ok">gültig</span>' : `<span class="pill bad">ungültig</span><div class="code">${esc(d.formatError)}</div>`}</td>
        <td>${d.infected ? `<span class="pill bad">Virus</span><div class="code">${esc(d.viruses.join(', '))}</div>` : '<span class="pill ok">sauber</span>'}</td>
      </tr>`).join('')}</tbody></table>`;
  } else if (details.length) {
    detailHtml = `<table><thead><tr><th>Feld</th><th>Problem</th></tr></thead><tbody>${details.map((d) => `
      <tr><td>${esc(fieldLabel(d.path))}</td><td>${esc(fieldMessage(d))}</td></tr>`).join('')}</tbody></table>`;
  }

  showResult('bad', `
    <div class="verdict"><strong>✖ Abgelehnt</strong><span class="code">HTTP ${status} · ${esc(err.code)}</span></div>
    <p>${esc(EXPLAIN[err.code] || err.message)}</p>
    ${detailHtml}`);
}

/* ---------------- Gespeicherte Uploads ---------------- */
async function api(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { msg = (await res.json()).error.message; } catch { /* ignorieren */ }
    throw new Error(msg);
  }
  return res;
}

const personOf = (m) => (m.firstName ? `${m.firstName} ${m.lastName}` : m.title || '–');

async function loadRecords() {
  const list = $('records');
  try {
    const { records } = await (await api('/records')).json();
    if (!records.length) { list.innerHTML = '<li class="muted">Noch keine Uploads gespeichert.</li>'; return; }
    const shown = records.slice(0, MAX_SHOWN_RECORDS);
    const full = await Promise.all(shown.map((r) => api(`/records/${r.id}`).then((x) => x.json()).catch(() => null)));
    list.innerHTML = full.filter(Boolean).map((r) => `
      <li>
        <div class="rtitle">${esc(personOf(r.metadata))}</div>
        <div class="rmeta">${new Date(r.createdAt).toLocaleString('de-AT')} · ${r.files.length ? `${r.files.length} Datei(en)` : 'ohne Dateien'}</div>
        <div class="rfiles">${r.files.map((f) => `
          <button type="button" class="ghost small" data-rec="${esc(r.id)}" data-file="${esc(f.fileId)}" data-name="${esc(f.originalName)}">⬇ ${esc(f.originalName)}</button>`).join('')}
        </div>
      </li>`).join('') + (records.length > MAX_SHOWN_RECORDS ? `<li class="muted">… und ${records.length - MAX_SHOWN_RECORDS} ältere</li>` : '');
  } catch (err) {
    list.innerHTML = `<li class="muted">Liste nicht verfügbar: ${esc(err.message)}</li>`;
  }
}

$('records').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-rec]');
  if (!b) return;
  try {
    const blob = await (await api(`/records/${b.dataset.rec}/files/${b.dataset.file}`)).blob();
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: b.dataset.name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    showResult('warn', `<div class="verdict"><strong>Download fehlgeschlagen</strong></div><p>${esc(err.message)}</p>`);
  }
});
$('refreshBtn').addEventListener('click', loadRecords);

/* ---------------- Serverstatus ---------------- */
async function checkHealth() {
  const box = $('health');
  const text = $('healthText');
  try {
    const res = await fetch(`${API}/health`);
    const data = await res.json();
    if (!res.ok || !data.clamav.reachable) throw new Error(data.clamav && data.clamav.error ? data.clamav.error : 'ClamAV nicht erreichbar');
    const parts = String(data.clamav.version).split('/'); // "ClamAV 1.5.5/28196/Sun Nov 29 06:25:42 2026"
    const dbDate = parts[2] ? new Date(parts[2]) : null;
    let info = `Server OK · ${parts[0]}`;
    box.className = 'status ok';
    if (dbDate && !Number.isNaN(dbDate.getTime())) {
      const days = Math.floor((Date.now() - dbDate.getTime()) / 86400000);
      info += ` · Signaturen vom ${dbDate.toLocaleDateString('de-AT')}`;
      if (days > 2) { info += ` (${days} Tage alt!)`; box.className = 'status bad'; }
    }
    text.textContent = info;
  } catch (err) {
    box.className = 'status bad';
    text.textContent = `Server/ClamAV nicht bereit: ${err.message}`;
  }
}

/* ---------------- Start ---------------- */
checkHealth();
setInterval(checkHealth, 30000);
loadRecords();
