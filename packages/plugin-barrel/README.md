# @kubb/plugin-barrel

> [!WARNING]
> Deprecated. Barrel files are built into Kubb since v6, so this package only exports a `pluginBarrel()` that does nothing.

Remove `pluginBarrel()` from `plugins` and set `output.barrel` on the config, on a plugin, or on both:

```ts
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: 'src/gen', barrel: { type: 'named' } },
  plugins: [pluginTs({ output: { path: 'types', barrel: { type: 'all' } } })],
})
```
