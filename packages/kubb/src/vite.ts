import plugin from 'unplugin-kubb/vite'

// Its own constant, so an editor does not mark `kubb/vite` as deprecated along with `unplugin-kubb/vite`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
