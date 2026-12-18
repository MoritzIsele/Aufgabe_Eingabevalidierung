FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

# Verzeichnisse für Temp (Quarantäne) und persistente Daten, Betrieb als unprivilegierter User
RUN mkdir -p /data /tmp/uploads && chown -R node:node /data /tmp/uploads
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health/live || exit 1

CMD ["node", "src/index.js"]
