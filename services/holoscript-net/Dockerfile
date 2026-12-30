# HoloScript Net Service — Monorepo Build
#
# Must be built from workspace root: docker build -f services/holoscript-net/Dockerfile .
# Dependency chain: holoscript-net → core + mcp-server + runtime + r3f-renderer

ARG PNPM_VERSION=9.15.9

FROM node:20-alpine AS base
ARG PNPM_VERSION
RUN apk add --no-cache libc6-compat dumb-init chromium
RUN if [ -x /usr/bin/chromium-browser ] && [ ! -e /usr/bin/chromium ]; then ln -s /usr/bin/chromium-browser /usr/bin/chromium; fi
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
ENV CHROMIUM_PATH=/usr/bin/chromium
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium

# Collect all package manifests (package.json + tsconfig*.json) for workspace-aware install
FROM base AS manifests
WORKDIR /app
COPY . .
RUN find packages services benchmarks \( -name "package.json" -o -name "tsconfig*.json" \) \
	-not -path "*/node_modules/*" \
	-exec sh -c 'mkdir -p /manifests/$(dirname {}) && cp {} /manifests/{}' \; 2>/dev/null; true

# Build stage — workspace-aware, uses root pnpm-lock.yaml
FROM base AS builder
WORKDIR /app

# Copy workspace config + all package manifests for lockfile resolution
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc tsconfig.base.json tsconfig.json ./
COPY --from=manifests /manifests/ ./

# Install all workspace dependencies using the frozen root lockfile
RUN pnpm install --frozen-lockfile --ignore-scripts

# Copy source packages in dependency order
COPY packages/crdt/ packages/crdt/
COPY packages/crdt-spatial/ packages/crdt-spatial/
COPY packages/agent-protocol/ packages/agent-protocol/
COPY packages/core-types/ packages/core-types/
COPY packages/meaning/ packages/meaning/
COPY packages/core/ packages/core/
COPY packages/marketplace-api/ packages/marketplace-api/
COPY packages/mesh/ packages/mesh/
COPY packages/platform/ packages/platform/
COPY packages/framework/ packages/framework/
COPY packages/uaal/ packages/uaal/
COPY packages/holoembed/ packages/holoembed/
COPY packages/engine/ packages/engine/
COPY packages/ui/ packages/ui/
COPY packages/llm-provider/ packages/llm-provider/
COPY packages/config/ packages/config/
COPY packages/cli/ packages/cli/
# mcp-server's build pulls these three plugin runtimes in by relative path
# (src/domain-plugin-runtime.ts), so their sources must be in the image.
COPY packages/plugins/energy-grid-plugin/ packages/plugins/energy-grid-plugin/
COPY packages/plugins/fitness-wellness-plugin/ packages/plugins/fitness-wellness-plugin/
COPY packages/plugins/travel-hospitality-plugin/ packages/plugins/travel-hospitality-plugin/
COPY packages/mcp-server/ packages/mcp-server/
COPY packages/runtime/ packages/runtime/
# r3f-renderer takes @holoscript/std/uaal-abi from std's source (an alias in
# its tsup config), so the source must be in the image. std is not built
# here: nothing in this image reads its output.
COPY packages/std/ packages/std/
COPY packages/r3f-renderer/ packages/r3f-renderer/
COPY services/holoscript-net/ services/holoscript-net/

# Build workspace dependencies (no dts for speed in Docker)
RUN cd packages/crdt && pnpm exec tsup --no-dts
RUN cd packages/crdt-spatial && pnpm exec tsup --no-dts
RUN cd packages/agent-protocol && pnpm exec tsup --no-dts
RUN cd packages/core-types && pnpm exec tsup --no-dts
# uaal bundles @holoscript/meaning into its own output (noExternal in its tsup
# config), so meaning must be built before uaal or that step cannot resolve it.
RUN cd packages/meaning && pnpm exec tsup --no-dts
RUN cd packages/config && pnpm exec tsup --no-dts
RUN cd packages/llm-provider && pnpm exec tsup --no-dts
RUN cd packages/platform && pnpm exec tsup --no-dts
RUN cd packages/core && pnpm exec tsup --no-dts
RUN cd packages/mesh && pnpm exec tsup --no-dts
RUN cd packages/framework && pnpm exec tsup --config tsup.config.ts --no-dts
RUN cd packages/uaal && pnpm exec tsup --no-dts
# The page bundle (build:client) follows engine's output into
# @holoscript/holoembed, so holoembed must be built too.
RUN cd packages/holoembed && pnpm exec tsup --no-dts
RUN cd packages/engine && pnpm exec tsup --no-dts
RUN cd packages/ui && pnpm exec tsup --no-dts
RUN cd packages/mcp-server && pnpm exec tsup --no-dts
RUN cd packages/runtime && pnpm exec tsup --no-dts
RUN cd packages/r3f-renderer && pnpm exec tsup --no-dts

# Force workspace symlinks during client bundling. The manifest-first Docker
# install can leave service-local workspace links stale after the full source
# packages are copied into the image.
RUN mkdir -p /app/node_modules/@holoscript && \
	rm -rf /app/node_modules/@holoscript/core \
		/app/node_modules/@holoscript/core-types \
		/app/node_modules/@holoscript/mesh \
		/app/node_modules/@holoscript/platform \
		/app/node_modules/@holoscript/framework \
		/app/node_modules/@holoscript/mcp-server \
		/app/node_modules/@holoscript/runtime \
		/app/node_modules/@holoscript/r3f-renderer \
		/app/node_modules/@holoscript/uaal \
		/app/node_modules/@holoscript/engine \
		/app/node_modules/@holoscript/ui \
		/app/node_modules/@holoscript/config \
		/app/node_modules/@holoscript/llm-provider \
		/app/node_modules/@holoscript/crdt \
		/app/node_modules/@holoscript/crdt-spatial \
		/app/node_modules/@holoscript/agent-protocol \
		/app/node_modules/@holoscript/meaning \
		/app/node_modules/@holoscript/holoembed && \
	ln -s /app/packages/core /app/node_modules/@holoscript/core && \
	ln -s /app/packages/core-types /app/node_modules/@holoscript/core-types && \
	ln -s /app/packages/mesh /app/node_modules/@holoscript/mesh && \
	ln -s /app/packages/platform /app/node_modules/@holoscript/platform && \
	ln -s /app/packages/framework /app/node_modules/@holoscript/framework && \
	ln -s /app/packages/mcp-server /app/node_modules/@holoscript/mcp-server && \
	ln -s /app/packages/runtime /app/node_modules/@holoscript/runtime && \
	ln -s /app/packages/r3f-renderer /app/node_modules/@holoscript/r3f-renderer && \
	ln -s /app/packages/uaal /app/node_modules/@holoscript/uaal && \
	ln -s /app/packages/engine /app/node_modules/@holoscript/engine && \
	ln -s /app/packages/ui /app/node_modules/@holoscript/ui && \
	ln -s /app/packages/config /app/node_modules/@holoscript/config && \
	ln -s /app/packages/llm-provider /app/node_modules/@holoscript/llm-provider && \
	ln -s /app/packages/crdt /app/node_modules/@holoscript/crdt && \
	ln -s /app/packages/crdt-spatial /app/node_modules/@holoscript/crdt-spatial && \
	ln -s /app/packages/agent-protocol /app/node_modules/@holoscript/agent-protocol && \
	ln -s /app/packages/meaning /app/node_modules/@holoscript/meaning && \
	ln -s /app/packages/holoembed /app/node_modules/@holoscript/holoembed

# Build the service (client + server)
WORKDIR /app/services/holoscript-net
# Build the server with the package's own script. A second copy of that
# command used to live here and fell behind it: it bundled the MCP SDK into
# the ESM output, and the server then died at start with
# "Dynamic require of \"path\" is not supported".
RUN pnpm run build:client && \
	pnpm run build:server

# Production stage
FROM base AS runner
WORKDIR /app

# Copy workspace config + manifests for proper workspace symlink resolution
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc ./
COPY --from=manifests /manifests/ ./

# Install production dependencies only
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

# Copy built artifacts from builder
COPY --from=builder /app/packages/crdt/dist packages/crdt/dist
COPY --from=builder /app/packages/crdt-spatial/dist packages/crdt-spatial/dist
COPY --from=builder /app/packages/agent-protocol/dist packages/agent-protocol/dist
COPY --from=builder /app/packages/core-types/dist packages/core-types/dist
# core's output imports @holoscript/meaning at run time: without this copy,
# core, framework, crdt-spatial and runtime cannot be loaded in this image.
COPY --from=builder /app/packages/meaning/dist packages/meaning/dist
COPY --from=builder /app/packages/mesh/dist packages/mesh/dist
COPY --from=builder /app/packages/platform/dist packages/platform/dist
COPY --from=builder /app/packages/core/dist packages/core/dist
COPY --from=builder /app/packages/framework/dist packages/framework/dist
COPY --from=builder /app/packages/uaal/dist packages/uaal/dist
COPY --from=builder /app/packages/holoembed/dist packages/holoembed/dist
COPY --from=builder /app/packages/engine/dist packages/engine/dist
COPY --from=builder /app/packages/ui/dist packages/ui/dist
COPY --from=builder /app/packages/config/dist packages/config/dist
COPY --from=builder /app/packages/llm-provider/dist packages/llm-provider/dist
COPY --from=builder /app/packages/mcp-server/dist packages/mcp-server/dist
COPY --from=builder /app/packages/runtime/dist packages/runtime/dist
COPY --from=builder /app/packages/r3f-renderer/dist packages/r3f-renderer/dist
COPY --from=builder /app/services/holoscript-net/dist services/holoscript-net/dist

# Force workspace symlinks so externalized packages resolve at runtime
RUN mkdir -p /app/node_modules/@holoscript && \
	ln -sfn /app/packages/core /app/node_modules/@holoscript/core && \
	ln -sfn /app/packages/core-types /app/node_modules/@holoscript/core-types && \
	ln -sfn /app/packages/mesh /app/node_modules/@holoscript/mesh && \
	ln -sfn /app/packages/platform /app/node_modules/@holoscript/platform && \
	ln -sfn /app/packages/framework /app/node_modules/@holoscript/framework && \
	ln -sfn /app/packages/mcp-server /app/node_modules/@holoscript/mcp-server && \
	ln -sfn /app/packages/runtime /app/node_modules/@holoscript/runtime && \
	ln -sfn /app/packages/r3f-renderer /app/node_modules/@holoscript/r3f-renderer && \
	ln -sfn /app/packages/uaal /app/node_modules/@holoscript/uaal && \
	ln -sfn /app/packages/engine /app/node_modules/@holoscript/engine && \
	ln -sfn /app/packages/ui /app/node_modules/@holoscript/ui && \
	ln -sfn /app/packages/config /app/node_modules/@holoscript/config && \
	ln -sfn /app/packages/llm-provider /app/node_modules/@holoscript/llm-provider && \
	ln -sfn /app/packages/crdt /app/node_modules/@holoscript/crdt && \
	ln -sfn /app/packages/crdt-spatial /app/node_modules/@holoscript/crdt-spatial && \
	ln -sfn /app/packages/agent-protocol /app/node_modules/@holoscript/agent-protocol && \
	ln -sfn /app/packages/meaning /app/node_modules/@holoscript/meaning && \
	ln -sfn /app/packages/holoembed /app/node_modules/@holoscript/holoembed

# Express shows stack traces and internal paths on its error pages unless this is set.
# Set after the install above, so it changes nothing about what is installed.
ENV NODE_ENV=production

WORKDIR /app/services/holoscript-net
EXPOSE 3000
CMD ["dumb-init", "node", "dist/server/server.js"]
