# Kubb Runner Changelog

## Unreleased

### Changed

- The Docker runner now lives in the Kubb repository under `docker/runner/`.
- The runner loads the config with the loader of the Kubb CLI, so a config loads the same way under `kubb generate` and in Studio. A `.js` config and the TypeScript files a config imports are read again on every load.
- The image starts with an empty plugin list. Install the extensions your project needs from Studio or add them to a derived image.
- A failed ping to `KUBB_RUNNER_HEARTBEAT_URL` now logs the HTTP status, such as `HTTP 503`, instead of `Error`.
- The image is built on Alpine with Alpine's Node.js package instead of Debian, which shrinks it from about 520 MB to about 215 MB. It now runs Node.js 26, and the `NODE_VERSION` build argument is replaced by `ALPINE_VERSION`. An extension with a native dependency needs a musl build of it.

### Added

- GitHub Actions now smoke-tests the runner image and publishes multi-architecture images to Docker Hub.
- Stable Kubb releases build the runner image with its Kubb packages pinned to the released version.
- The runner builds a package when Studio asks, if the image has `@kubb/build`. Without it, the runner refuses the build and names the missing package.

### Fixed

- The image pins Kubb 5.36.1, so Studio can save the spec, add extensions, and read the input again with the renamed permissions.
- Kubb errors and Studio command results in the runner log no longer include the credentials, query string, or fragment of a URL, so the signature of a presigned input URL stays out of the log.
