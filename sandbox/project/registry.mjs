// `kubb add` reads the Kubb registry over HTTPS, which the guest's network does not carry, so that request goes to
// runner.mjs, which serves the registry on port 7001. Loaded into every Node process through NODE_OPTIONS.
const REGISTRY = 'https://kubb.dev/registry/'
const { fetch } = globalThis

globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  return url.startsWith(REGISTRY) ? fetch(url.replace(REGISTRY, 'http://localhost:7001/registry/'), init) : fetch(input, init)
}
