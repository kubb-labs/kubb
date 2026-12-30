# Alpine's own nodejs package is about half the size of the official Node build, so the image uses it.
# The Alpine release decides the Node.js version: 3.25 ships Node.js 26. Bump ALPINE_VERSION to move to a newer one.
# Build with --pull (or `pull: true` in CI) so a cached alpine does not pin an old patch release.
# A cached `apk add` layer keeps its old Node.js too, so the publish builds rebuild the `base` stage.
ARG ALPINE_VERSION=3.25
# The baked-in packages are listed in data/package.json, pinned by data/package-lock.json, and installed with
# `npm ci` installs the locked runtime. Studio can install extensions with `kubb add` (KUBB_RUNNER_ALLOW_ADD).

# Stage 1: Node.js and npm, shared by the installer and the runtime so native dependencies match its libc.
FROM alpine:${ALPINE_VERSION} AS base
# Node.js 26.0.0 to 26.15.0 have CVE-2026-143945, a JSON.parse flaw that can run remote code. The build fails on them.
RUN apk add --no-cache 'nodejs>=26.15.1' npm

# Stage 2: the runner and the user's project share one npm project in data/, with a lockfile, so `kubb add`
# and `kubb update` change only what they need and every plugin loads the runner's @kubb/core.
FROM base AS installer
WORKDIR /tmp/data
COPY data ./
# Source maps, READMEs and changelogs are about a quarter of node_modules, and nothing reads them at runtime.
# Type declarations and licenses stay.
RUN npm ci --no-audit --no-fund \
    && find node_modules -type f \( -name '*.map' -o -iname 'README*' -o -iname 'CHANGELOG*' \) -delete \
    && mkdir -p /tmp/image && cp package.json package-lock.json /tmp/image/ \
    && if [ -d packages ]; then cp -r packages /tmp/image/; fi \
    && cp package-lock.json node_modules/.kubb-image
# This is HOME in the final image, kept apart from the app's own WORKDIR so mounting a real ~/.kubb
# over it never touches the app's code or data.
RUN mkdir -p /home/kubb/.kubb/cache && chown -R 1000:1000 /home/kubb

# Stage 3: runtime. git is here for a managed runner, which fetches a spec from a public git repository.
# The runner runs as the `node` user, the same uid 1000 the official Node image has.
FROM base
RUN apk add --no-cache git \
    && addgroup -g 1000 node \
    && adduser -u 1000 -G node -s /bin/sh -D node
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
    KUBB_RUNNER_ALLOW_ADD=false \
    KUBB_RUNNER_ALLOW_UPDATE=false \
    KUBB_RUNNER_ALLOW_REMOVE=false \
    KUBB_RUNNER_ALLOW_INPUT_EDIT=false \
    KUBB_RUNNER_ALLOW_READ=false \
    KUBB_RUNNER_ALLOW_READ_INPUT=false \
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
