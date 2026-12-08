import { define } from 'gunshi'
import { configArg, logLevelArg, studioConnectionArgs } from '../shared.ts'

export const command = define({
  name: 'build',
  description: 'Generate and publish a Kubb Studio build from CI.',
  examples: ['kubb studio build', 'kubb studio build --json'].join('\n'),
  toKebab: true,
  args: {
    ...configArg,
    ...studioConnectionArgs,
    id: {
      type: 'string',
      description: 'Stable identity for the CI runner, such as a pull request. Auto-detected on GitHub Actions, GitLab CI, Bitbucket Pipelines and CircleCI',
    },
    baseId: {
      type: 'string',
      description:
        "Identity of another CI runner, such as the base branch's, to also compare this build with. Auto-detected on GitHub pull requests and GitLab merge requests",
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
    const { runner } = await import('../../runners/studio/build.ts')
    await runner(ctx)
  },
})
