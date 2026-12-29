#!/usr/bin/env bash
# Builds the four files of Kubb Studio's browser sandbox into ./dist. README.md describes each.
# Needs curl, tar, npm, llvm-strip (llvm), mkfs.erofs (erofs-utils), Node 24 for the snapshot, and this
# repository's packages installed, for Unkernel.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="${1:-$here/dist}"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

# The Kubb release on the disk: the one this checkout holds, which a release has just published.
KUBB_VERSION="${KUBB_VERSION:-$(node -p "require(process.argv[1]).version" "$here/../packages/kubb/package.json")}"
NODE_VERSION="${NODE_VERSION:-24.24.0}"
# Of node-v$NODE_VERSION-linux-arm64-musl.tar.xz. Update it with NODE_VERSION.
NODE_SHA256="${NODE_SHA256:-3f0a3885bf3c93db5500486815ea373998a29321d3db85dd87e332509deff91a}"
# The Alpine release Unkernel's image is built from, so libgcc matches its musl.
ALPINE_VERSION="${ALPINE_VERSION:-3.24}"
# The `unkernel` catalog entry, which @kubb/sandbox restores the snapshot with too.
UNKERNEL_VERSION="$(node -p "require(process.argv[1]).version" "$here/node_modules/unkernel/package.json")"
# A rebuild of a released version must use the Unkernel that version's @kubb/sandbox restores with. Only a package that
# is not on npm yet skips the check: any other failure stops the build. A pull request that updates Unkernel sets
# SANDBOX_UNKERNEL_CHECK=0, because it builds the latest release with the new Unkernel and uploads nothing.
npm_error="$(mktemp)"
if ! released="$(npm view "@kubb/sandbox@$KUBB_VERSION" dependencies.unkernel 2>"$npm_error")"; then
  if ! grep -q E404 "$npm_error"; then
    echo "Could not ask npm which Unkernel @kubb/sandbox $KUBB_VERSION restores with:" >&2
    cat "$npm_error" >&2
    exit 1
  fi
  released=""
fi
rm -f "$npm_error"
if [ "${SANDBOX_UNKERNEL_CHECK:-1}" != 0 ] && [ -n "$released" ] && [ "$released" != "$UNKERNEL_VERSION" ]; then
  echo "@kubb/sandbox $KUBB_VERSION restores with Unkernel $released, and this checkout has $UNKERNEL_VERSION. Build from that release's commit." >&2
  exit 1
fi

node_dist="https://unofficial-builds.nodejs.org/download/release/v$NODE_VERSION"
alpine_repo="https://dl-cdn.alpinelinux.org/alpine/v$ALPINE_VERSION/main/aarch64"
unkernel_release="https://github.com/pithings/unkernel/releases/download/v$UNKERNEL_VERSION"

fetch() {
  curl --fail --silent --show-error --location --retry 3 --output "$2" "$1"
}

sha256_of() {
  sha256sum "$1" | cut -d' ' -f1
}

mkdir -p "$out" "$stage/root/lib" "$stage/root/project" "$stage/downloads"

echo "Node $NODE_VERSION for arm64 musl"
node_archive="node-v$NODE_VERSION-linux-arm64-musl.tar.xz"
node_folder="${node_archive%.tar.xz}"
fetch "$node_dist/$node_archive" "$stage/downloads/$node_archive"
[ "$(sha256_of "$stage/downloads/$node_archive")" = "$NODE_SHA256" ] || { echo "Checksum mismatch for $node_archive" >&2; exit 1; }
# npm comes along, since `kubb add` installs an extension with it.
tar -xJf "$stage/downloads/$node_archive" -C "$stage/root" --strip-components=1 "$node_folder/bin/node" "$node_folder/bin/npm" "$node_folder/lib/node_modules/npm"
# The build ships with debug symbols, which are more than half of the file.
llvm-strip "$stage/root/bin/node"

echo "libgcc from Alpine $ALPINE_VERSION"
fetch "$alpine_repo/APKINDEX.tar.gz" "$stage/downloads/APKINDEX.tar.gz"
tar -xzf "$stage/downloads/APKINDEX.tar.gz" -C "$stage/downloads" APKINDEX
# An index entry is a block of `key:value` lines: `P:` names the package and `V:` its version.
libgcc="$(awk -F: '$1 == "P" { found = $2 == "libgcc" } found && $1 == "V" { print $2; exit }' "$stage/downloads/APKINDEX")"
[ -n "$libgcc" ] || { echo "Alpine $ALPINE_VERSION has no libgcc" >&2; exit 1; }
fetch "$alpine_repo/libgcc-$libgcc.apk" "$stage/downloads/libgcc.apk"
# An apk is a tar archive with signature and metadata entries in front, which tar warns about.
tar -xzf "$stage/downloads/libgcc.apk" -C "$stage/root/lib" --strip-components=2 --warning=no-unknown-keyword usr/lib

echo "The project with Kubb $KUBB_VERSION"
cp "$here/project/package.json" "$here/project/kubb.config.mjs" "$here/project/registry.mjs" "$here/project/runner.mjs" "$here/../docker/runner/data/openapi.yaml" "$stage/root/project/"
# The flags pick the arm64 musl build of every native package, whatever machine this runs on.
npm install --prefix "$stage/root/project" --save-exact --omit=dev --os=linux --cpu=arm64 --libc=musl --no-audit --no-fund --ignore-scripts \
  "kubb@$KUBB_VERSION" "@kubb/studio@$KUBB_VERSION"

echo "kubb.erofs"
rm -f "$out/kubb.erofs"
# Not compressed: Unkernel's kernel reads only zstd, which needs erofs-utils 1.8 or later, and fails on lz4.
# A fixed time and owner keep the build reproducible.
mkfs.erofs -T0 --all-root --quiet "$out/kubb.erofs" "$stage/root"

echo "alpine.erofs from Unkernel $UNKERNEL_VERSION"
fetch "$unkernel_release/distros.json" "$stage/downloads/distros.json"
fetch "$unkernel_release/alpine.erofs" "$out/alpine.erofs"
expected="$(node -p "require(process.argv[1]).distros.find((distro) => distro.name === 'alpine').sha256" "$stage/downloads/distros.json")"
[ "$(sha256_of "$out/alpine.erofs")" = "$expected" ] || { echo "Checksum mismatch for alpine.erofs" >&2; exit 1; }

echo "kubb.snap.gz"
node "$here/snapshot.mjs" "$out" "$stage/root/project"

# The page downloads the snapshot whole before it can start, so its size is the start time on a slow connection.
snapshot_limit=$((35 * 1000 * 1000))
snapshot_size="$(stat -c %s "$out/kubb.snap.gz")"
[ "$snapshot_size" -le "$snapshot_limit" ] || { echo "kubb.snap.gz is $snapshot_size bytes, over the limit of $snapshot_limit" >&2; exit 1; }

echo "Check: add an extension and generate"
node "$here/verify.mjs" "$out" "$stage/root/project"

# What the build holds: the versions on its disks, for whoever checks a folder.
node -e "const [kubb, unkernel, node, version, sha256] = process.argv.slice(1); process.stdout.write(JSON.stringify({ kubb, unkernel, node, libgcc: { version, sha256 } }, null, 2) + '\n')" \
  "$KUBB_VERSION" "$UNKERNEL_VERSION" "$NODE_VERSION" "$libgcc" "$(sha256_of "$stage/downloads/libgcc.apk")" > "$out/sandbox.json"

ls -lh "$out/alpine.erofs" "$out/kubb.erofs" "$out/kubb.snap.gz"
