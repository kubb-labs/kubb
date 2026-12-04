#!/usr/bin/env sh
# Warn at session start when a project that uses Kubb cannot run the Kubb CLI. A project with no
# Kubb config and no `kubb` dependency gets no warning. This never installs anything: the commands
# run `npx kubb` and the MCP server runs `npx --no-install kubb mcp`, which both use a project-local
# or a global install, so the user decides how Kubb is installed.

uses_kubb() {
  for folder in '' .config/ configs/; do
    for name in kubb.config .kubbrc; do
      for ext in ts mts cts js mjs cjs; do
        if [ -f "${folder}${name}.${ext}" ]; then
          return 0
        fi
      done
    done
  done
  [ -f package.json ] && grep -q '"kubb"[[:space:]]*:' package.json
}

if ! uses_kubb; then
  exit 0
fi

if command -v kubb >/dev/null 2>&1; then
  exit 0
fi

if [ -x node_modules/.bin/kubb ]; then
  exit 0
fi

cat >&2 <<'MESSAGE'
Kubb CLI not found. The Kubb plugin commands run `npx kubb` and its MCP server runs
`npx --no-install kubb mcp`, so install it first:
  npm install -D kubb   # in the project
  npm install -g kubb   # or globally
MESSAGE
exit 2
