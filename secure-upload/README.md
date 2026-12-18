# Secure Upload – Dateien mit Virenprüfung hochladen

Client-Server-Anwendung: Vorname, Nachname und optional Dateien (JPG, PNG, PDF) werden hochgeladen,
mit **Joi** (Anfrage) und **Ajv** (JSON-Schema) validiert, per **Magic Bytes** geprüft, von **ClamAV**
gescannt und nur bei Erfolg gespeichert.

---

## Schnellstart

```bash
docker compose up -d
```

Danach im Browser öffnen: **`http://<IP-des-Rechners>:8090`** (auf demselben Rechner: `http://localhost:8090`).

Beim **ersten Start** lädt ClamAV die Virensignaturen herunter. Das dauert **3–10 Minuten**. Bis dahin zeigt die Oberfläche
oben rechts einen roten Punkt und Uploads werden mit „ClamAV nicht erreichbar“ abgelehnt. Danach einfach die Seite neu laden.

### Voraussetzungen

| Was | Warum | Prüfen mit |
|---|---|---|
| Docker Engine + Compose v2 (Linux) oder Docker Desktop (Windows/Mac) | startet alle Container | `docker --version` und `docker compose version` |
| **mind. 4 GB RAM** für Docker | ClamAV braucht bis zu 2,4 GB beim Laden der Signaturen | Docker Desktop: *Settings → Resources → Memory* · Linux: `free -h` |
| Internetzugang | Images laden, `npm install`, Virensignaturen | `docker pull hello-world` |
| Ports **3000** und **8090** frei | API und Oberfläche | Linux: `ss -tlnp \| grep -E ':3000\|:8090'` |

### Wenn `docker compose up -d` nicht reicht

| Problem | Lösung |
|---|---|
| `permission denied ... docker.sock` (Linux) | `sudo usermod -aG docker $USER`, dann ab- und wieder anmelden (oder `sudo` voranstellen) |
| `port is already allocated` | `.env` anlegen (siehe unten) und z. B. `CLIENT_PORT=8095` oder `SERVER_PORT=3005` setzen, dann `docker compose up -d` |
| ClamAV startet ständig neu / bleibt „unhealthy“ | zu wenig RAM → Docker mehr Speicher geben |
| Build schlägt bei `npm install` fehl / Images laden nicht | kein Internet oder Firmen-Proxy → Proxy in Docker eintragen (Docker Desktop: *Settings → Resources → Proxies*; Linux: siehe Docker-Doku „HTTP proxy“) |
| Signaturen werden nicht aktualisiert | Netzwerk blockiert `database.clamav.net` → `docker compose logs clamav` prüfen |
| Seite von einem anderen PC nicht erreichbar | Firewall: Ports 8090 (und 3000) freigeben, z. B. `sudo ufw allow 8090/tcp` |

### Einstellungen (optional)

Ohne `.env` gelten Standardwerte. Zum Ändern: `cp .env.example .env`, Werte anpassen, `docker compose up -d`.

| Variable | Standard | Bedeutung |
|---|---|---|
| `API_KEY` | `change-me-secure-upload` | Schlüssel für die API (nur Buchstaben/Ziffern). **Für echten Betrieb ändern!** |
| `CLIENT_PORT` | `8090` | Port der Web-Oberfläche |
| `SERVER_PORT` | `3000` | Port der API (z. B. für Postman) |
| `MAX_FILE_SIZE` | `10485760` | max. Dateigröße in Bytes (10 MB) |
| `MAX_FILES` | `5` | max. Dateien pro Upload |

---

## Architektur

```
 Browser ──► client (nginx) :8090 ──┐  hängt API-Key an      Docker-Netz "backend"
 Postman ──────────────────► :3000 ─┴─► server (Node/Express)
                                         1. API-Key prüfen
                                         2. Joi: Anfrage (Felder, Dateityp, Anzahl, Größe)
                                         3. Datei → /tmp/uploads (Quarantäne)
                                         4. Ajv: Vorname/Nachname gegen dataset.schema.json
                                         5. Magic Bytes (JPG/PNG/PDF)
                                         6. ClamAV INSTREAM ──► clamav :3310 (nur intern)
                                         7. OK → /data speichern, sonst alles löschen + Fehler
```

| Anforderung | Umsetzung |
|---|---|
| 1. Client sendet Dateien + Metadaten | Web-Oberfläche (`client/web`), CLI `client/client.js`, Postman; multipart **oder** JSON mit Base64 |
| 2. Joi + Ajv, temporärer Speicher | `server/src/validation/*`, Volume `upload-temp` |
| 3. ClamAV-Container, TCP 3310, freshclam | `clamav/clamav:stable`, `FRESHCLAM_CHECKS=24` (stündlich), Client `server/src/services/clamav.js` |
| 4. Nur gültige + saubere Dateien speichern | `server/src/services/uploadService.js` – ein Upload ist atomar: eine schlechte Datei → alles abgelehnt und gelöscht |
| 5. Getrennte Container, gemeinsames Netz | `docker-compose.yml`, Netz `backend`; Port 3310 ist am Host nicht erreichbar |

| HTTP | Code | Bedeutung |
|---|---|---|
| 201 | – | angenommen und gespeichert |
| 400 | `REQUEST_INVALID` | Joi: falscher Dateityp, zu viele Dateien, ungültiges Base64 … |
| 400 | `METADATA_INVALID` / `METADATA_NOT_JSON` | Ajv: Vor-/Nachname ungültig / kein JSON |
| 401 | `UNAUTHORIZED` | API-Key fehlt oder falsch |
| 413 | `LIMIT_FILE_SIZE` | Datei zu groß |
| 415 | `INVALID_FILE_TYPE` | Inhalt passt nicht zum Dateityp (Magic Bytes) |
| 422 | `MALWARE_DETECTED` | Virus gefunden |
| 503 | `SCANNER_UNAVAILABLE` | ClamAV (noch) nicht erreichbar – nichts wird angenommen |

---

## Prüfen, ob alles läuft

```bash
docker compose ps                         # clamav (healthy), server, client: running
docker compose logs -f clamav             # Fortschritt Signatur-Download (Strg+C beendet)
curl http://localhost:3000/api/health     # {"status":"ok","clamav":{"reachable":true,...}}
docker compose exec clamav clamdscan --version   # Datum der Virensignaturen
```

Nach Tests – abgelehnte Dateien müssen weg sein:
```bash
docker compose exec server ls /tmp/uploads       # leer
docker compose exec server ls /data/records      # nur angenommene Uploads
docker compose logs server | grep MALWARE        # protokollierte Virenfunde
```

## Testen mit Postman

1. Postman → **Import** → `postman/SecureUpload.postman_collection.json` und `postman/SecureUpload.postman_environment.json`.
2. Oben rechts Environment **„Secure Upload – 10.115.1.49“** wählen; dort `baseUrl` auf `http://<IP>:3000` und
   `apiKey` auf den `API_KEY` setzen (Standard `change-me-secure-upload`) → **Strg+S**.
3. Bei den zwei **Multipart**-Requests mit „(Datei(en) auswählen!)“ im Tab *Body* die Dateien aus `client/samples/` auswählen.
   Zeigt Postman ein ⚠ neben der Datei: *Settings → General → „Allow reading files outside working directory“* einschalten
   und Dateien neu auswählen.
4. Collection → **⋯ → Run** → *Stop run if an error occurs* abhaken → **Start run** → erwartet **41 passed**.

Abgelehnte Uploads (400/401/415/422) sind in Ordner 2 **gewollt** – entscheidend ist, dass die Tests grün sind.

## Weitere Clients und Tests

Kommandozeile (Node.js ≥ 18, keine Pakete nötig):
```bash
node client/client.js --url http://localhost:3000 --key change-me-secure-upload \
  --meta client/samples/metadata.json client/samples/test.png client/samples/test.pdf
```

Unit-Test der Pipeline ohne Docker (Mock-ClamAV):
```bash
cd server && npm install && cd .. && node test/pipeline.test.js
```

## API

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/api/health` | Status inkl. ClamAV (ohne API-Key) |
| POST | `/api/uploads` | Upload: `multipart/form-data` (Feld `metadata` + 0–5 Dateien im Feld `files`) oder `application/json` |
| GET | `/api/records` | Liste der Uploads |
| GET | `/api/records/:id` | ein Upload (Metadaten, Dateien, SHA-256, Scanergebnis) |
| GET | `/api/records/:id/files/:fileId` | Datei herunterladen |

Metadaten (Schema `server/src/validation/dataset.schema.json`):
```json
{ "firstName": "Max", "lastName": "Mustermann" }
```
Dateien sind optional (0–5). Vor- und Nachname sind Pflicht, 1–50 Zeichen, nur Buchstaben (inkl. Umlaute/Akzente), Leerzeichen, `-`, `'`, `.`; keine weiteren Felder.

JSON-Variante:
```json
{
  "metadata": { "firstName": "Max", "lastName": "Mustermann" },
  "files": [ { "filename": "test.png", "mimeType": "image/png", "data": "<Base64 ohne data:-Präfix>" } ]
}
```

## Stoppen / Aufräumen

```bash
docker compose down        # stoppen, Daten bleiben erhalten
docker compose down -v     # stoppen und ALLE Daten + Signaturen löschen
```
