import plugin from 'unplugin-kubb/nuxt'

// Its own constant, so an editor does not mark `kubb/nuxt` as deprecated along with `unplugin-kubb/nuxt`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
