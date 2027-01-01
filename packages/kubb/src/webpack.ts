import plugin from 'unplugin-kubb/webpack'

// Its own constant, so an editor does not mark `kubb/webpack` as deprecated along with `unplugin-kubb/webpack`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
