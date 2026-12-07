import { define } from 'gunshi'
import { configArg, logLevelArg, studioConnectionArgs, studioTokenArg } from '../shared.ts'

export const command = define({
  name: 'snapshot',
  description: 'Generate and publish a Kubb Studio snapshot from CI.',
  examples: ['kubb studio snapshot', 'kubb studio snapshot --json'].join('\n'),
  toKebab: true,
  args: {
    ...configArg,
    ...studioConnectionArgs,
    ...studioTokenArg,
    id: {
      type: 'string',
      description: 'Stable identity for the CI runner, such as a pull request. Auto-detected on GitHub Actions, GitLab CI, Bitbucket Pipelines and CircleCI',
    },
    baseId: {
      type: 'string',
      description:
        "Identity of another CI runner, such as the base branch's, to also compare this snapshot with. Auto-detected on GitHub pull requests and GitLab merge requests",
      toKebab: true,
    },
    name: {
      type: 'string',
      description: 'Package name for the generated tarball. Defaults to the name in package.json',
    },
    packageVersion: {
      type: 'string',
      description: 'Package version for the generated tarball. Defaults to the version in package.json',
      toKebab: true,
    },
    json: {
      type: 'boolean',
      description: 'Print the result as one JSON object instead of a summary',
      default: false,
    },
    ...logLevelArg,
  },
  async run(ctx) {
    const { runner } = await import('../../runners/studio/snapshot.ts')
    await runner(ctx)
  },
})
