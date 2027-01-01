import plugin from 'unplugin-kubb/esbuild'

// Its own constant, so an editor does not mark `kubb/esbuild` as deprecated along with `unplugin-kubb/esbuild`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
