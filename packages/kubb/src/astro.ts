import plugin from 'unplugin-kubb/astro'

// Its own constant and signature, so an editor does not mark `kubb/astro` as deprecated along with `unplugin-kubb/astro`.
const kubbPlugin: (...args: Parameters<typeof plugin>) => ReturnType<typeof plugin> = plugin

export default kubbPlugin
