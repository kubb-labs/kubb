# Major version only, so both stages track the latest 22.x.
# Build with --pull (or `pull: true` in CI) so a cached node:22-slim does not pin an old minor.
ARG NODE_VERSION=22
# The baked-in packages are listed in data/package.json, pinned by data/package-lock.json, and installed with
# `npm ci` installs the locked runtime. Studio can install extensions with `kubb add` (KUBB_RUNNER_ALLOW_INSTALL).

# Stage 1: same base as the runtime, so native dependencies match its libc.
# The runner and the user's project share one npm project in data/, with a lockfile, so `kubb add`
# and `kubb update` change only what they need and every plugin loads the runner's @kubb/core.
FROM node:${NODE_VERSION}-slim AS installer
WORKDIR /tmp/data
COPY data ./
RUN npm ci --no-audit --no-fund \
    && mkdir -p /tmp/image && cp package.json package-lock.json /tmp/image/ \
    && cp package-lock.json node_modules/.kubb-image
# This is HOME in the final image, kept apart from the app's own WORKDIR so mounting a real ~/.kubb
# over it never touches the app's code or data.
RUN mkdir -p /home/kubb/.kubb/cache && chown -R 1000:1000 /home/kubb

# Stage 2: runtime. git is here for a managed runner, which fetches a spec from a public git repository.
FROM node:${NODE_VERSION}-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /kubb/runner

# Environment defaults. `kubb add` saves plugins as devDependencies, which npm skips under
# NODE_ENV=production, so NPM_CONFIG_INCLUDE=dev keeps them installed.
ENV NODE_ENV=production \
    NPM_CONFIG_INCLUDE=dev \
    PORT=3000 \
    HOST=0.0.0.0 \
    HOME=/home/kubb \
    KUBB_RUNNER_ROOT=/kubb/runner/data \
    KUBB_RUNNER_CONFIG=kubb.config.ts \
    KUBB_RUNNER_ALLOW_WRITE=false \
    KUBB_RUNNER_ALLOW_CONFIG_EDIT=false \
    KUBB_RUNNER_ALLOW_INSTALL=false \
    KUBB_RUNNER_ALLOW_UPDATE=false \
    KUBB_RUNNER_ALLOW_REMOVE=false \
    KUBB_RUNNER_ALLOW_SAVE_INPUT=false \
    KUBB_RUNNER_ALLOW_READ=false \
    KUBB_RUNNER_ALLOW_READ_AST=false \
    KUBB_STUDIO_URL=https://kubb.studio \
    KUBB_RUNNER_RETRY_TIMEOUT=30000 \
    KUBB_RUNNER_HEARTBEAT_INTERVAL=30000 \
    KUBB_RUNNER_MAX_CONCURRENT=1 \
    KUBB_RUNNER_ALLOW_EXEC=false

EXPOSE ${PORT}

COPY --link --chown=1000:1000 dist ./dist
COPY --link --chown=1000:1000 package.json ./
COPY --chown=1000:1000 --from=installer /tmp/data /kubb/runner/data
COPY --chown=1000:1000 --from=installer /tmp/image /kubb/runner/image
COPY --from=installer --chown=1000:1000 /home/kubb /home/kubb
# The runner resolves its own packages from the project's tree.
RUN ln -s data/node_modules /kubb/runner/node_modules

USER 1000

CMD [ "sh", "-c", "node dist/refresh.js; exec node dist/index.js" ]
