import plugin from 'unplugin-kubb/rolldown'

// Its own constant, so an editor does not mark `kubb/rolldown` as deprecated along with `unplugin-kubb/rolldown`.
const kubbPlugin: typeof plugin = plugin

export default kubbPlugin
