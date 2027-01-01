import plugin from 'unplugin-kubb/farm'

// Its own constant, so an editor does not mark `kubb/farm` as deprecated along with `unplugin-kubb/farm`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
