# Multi-stage production Dockerfile for WellDropp WorkOS API
# Ready for Hugging Face Spaces (Docker SDK, port 7860), Koyeb, Railway, or any container host

FROM node:22-alpine AS builder
WORKDIR /app

COPY backend/package*.json ./
RUN npm install --include=dev

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=7860

COPY backend/package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

# Run as non-root user (UID 1000 matches Hugging Face Spaces requirements)
RUN mkdir -p /app/uploads && chown -R node:node /app
USER node

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 7860) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
