# Multi-stage build for optimized production image
# NODE_IMAGE lets CI pull the official image from a mirror (e.g. public.ecr.aws/docker/library/node:22-alpine)
# to avoid Docker Hub rate limits on shared build hosts.
ARG NODE_IMAGE=node:22-alpine

# Stage 1: Build stage
FROM ${NODE_IMAGE} AS builder

# Set working directory
WORKDIR /app

# Copy package files (+ workspace manifests the lockfile links to)
COPY package*.json ./
COPY packages ./packages

# Install dependencies (including dev dependencies for build)
# Use --legacy-peer-deps to handle Express 5 compatibility
# Use --ignore-scripts to skip the prepare hook (git not available in Alpine)
RUN npm ci --legacy-peer-deps --ignore-scripts

# Copy application code
COPY . .

# Build frontend assets — same script the canonical Render service's build
# command and CI's deploy gate use, so the two production services can't
# drift in how the frontend is built.
RUN npm run build:frontend

# Remove dev dependencies
RUN npm prune --production

# Stage 2: Production stage
FROM ${NODE_IMAGE}

# Install dumb-init and upgrade all Alpine packages to pick up security patches
RUN apk add --no-cache dumb-init && apk upgrade --no-cache

# Remove npm from production image — not needed at runtime (app runs via
# node directly), and eliminates Trivy CVE flags from npm's bundled deps
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Set working directory
WORKDIR /app

# Copy built application from builder
COPY --from=builder --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nodejs:nodejs /app/client/dist ./client/dist
COPY --from=builder --chown=nodejs:nodejs /app/client/public ./client/public
COPY --from=builder --chown=nodejs:nodejs /app/package*.json ./
COPY --from=builder --chown=nodejs:nodejs /app/ecosystem.config.js ./
COPY --from=builder --chown=nodejs:nodejs /app/app.js ./
COPY --from=builder --chown=nodejs:nodejs /app/server.js ./
COPY --from=builder --chown=nodejs:nodejs /app/config ./config
COPY --from=builder --chown=nodejs:nodejs /app/models ./models
COPY --from=builder --chown=nodejs:nodejs /app/routes ./routes
COPY --from=builder --chown=nodejs:nodejs /app/middleware ./middleware
COPY --from=builder --chown=nodejs:nodejs /app/utils ./utils
COPY --from=builder --chown=nodejs:nodejs /app/controllers ./controllers
COPY --from=builder --chown=nodejs:nodejs /app/services ./services
COPY --from=builder --chown=nodejs:nodejs /app/constants ./constants
COPY --from=builder --chown=nodejs:nodejs /app/validators ./validators
# Workspace packages and background workers (node_modules links to packages/*).
COPY --from=builder --chown=nodejs:nodejs /app/packages ./packages
COPY --from=builder --chown=nodejs:nodejs /app/workers ./workers
# Ops scripts (index migration, seeds) run as one-off ECS tasks with the same image
COPY --from=builder --chown=nodejs:nodejs /app/scripts ./scripts

# Create directories for uploads and logs
RUN mkdir -p uploads logs && \
    chown -R nodejs:nodejs uploads logs

# Git SHA of this build, reported by /api/v1/health as deploymentCommit
ARG DEPLOYMENT_COMMIT=unknown
ENV DEPLOYMENT_COMMIT=${DEPLOYMENT_COMMIT}

# Switch to non-root user
USER nodejs

# Expose port
EXPOSE 5000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://localhost:5000/api/v1/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Use dumb-init to handle signals properly
ENTRYPOINT ["dumb-init", "--"]

# Start application with direct node (recommended for containerized environments like Render)
# PM2 is designed for VPS/bare metal, not PaaS containers
CMD ["node", "--max-old-space-size=512", "server.js"]
