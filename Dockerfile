FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production MUSHRUSH_NETWORK=online
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node . .
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}${APP_BASE_PATH:-}/" >/dev/null || exit 1
CMD ["node", "mushrush/server/index.js"]
