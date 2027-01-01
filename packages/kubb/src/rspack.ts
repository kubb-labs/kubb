import plugin from 'unplugin-kubb/rspack'

// Its own constant, so an editor does not mark `kubb/rspack` as deprecated along with `unplugin-kubb/rspack`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
