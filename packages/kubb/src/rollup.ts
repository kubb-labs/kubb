import plugin from 'unplugin-kubb/rollup'

// Its own constant, so an editor does not mark `kubb/rollup` as deprecated along with `unplugin-kubb/rollup`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
