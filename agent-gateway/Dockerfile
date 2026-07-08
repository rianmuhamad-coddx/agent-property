# syntax=docker/dockerfile:1.7
#
# Multi-stage production build for the Agent Gateway Next.js app.
# Stage 1: install deps.   Stage 2: build.   Stage 3: minimal runtime.

FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

# ---- 1. Install dependencies (cached layer) ---------------------
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund

# ---- 2. Build the Next.js app ----------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# `output: "standalone"` is NOT enabled in next.config.ts, so we copy the
# full .next/ directory + node_modules to the runner for portability with
# any Docker host. Standalone is recommended for prod rewrite later.
RUN npm run build

# ---- 3. Minimal runtime layer ----------------------------------
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup --system --gid 1001 nodejs \
 && adduser  --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
USER nextjs
EXPOSE 3000
ENV HOSTNAME="0.0.0.0"
CMD ["npm", "start"]
