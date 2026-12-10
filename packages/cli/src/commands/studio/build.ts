import { define } from 'gunshi'
import { configArg, logLevelArg, studioConnectionArgs } from '../shared.ts'

export const command = define({
  name: 'build',
  description: 'Generate and publish a Kubb Studio build with the CI token in KUBB_TOKEN, from CI or locally.',
  examples: [
    'kubb studio build',
    'kubb studio build --bump minor',
    'kubb studio build --package-version 2.0.0-beta.1',
    `kubb studio build --publish 'npm publish "$KUBB_TARBALL"' --published-url 'https://www.npmjs.com/package/{name}/v/{version}'`,
    'kubb studio build --json',
  ].join('\n'),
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
    packageVersion: {
      type: 'string',
      description: 'Exact version for the build. Must be valid semver, new, and higher than the last release. Wins over --bump and package.json',
      toKebab: true,
    },
    bump: {
      type: 'enum',
      choices: ['patch', 'minor', 'major'] as const,
      description: "Raise the project's last release. Wins over the package.json version. Refused in a date-versioned project",
    },
    publish: {
      type: 'string',
      description:
        'Publish the build with your own credentials instead of uploading it to Studio. Runs this shell command with KUBB_TARBALL, KUBB_PACKAGE_NAME, KUBB_PACKAGE_VERSION and KUBB_INTEGRITY set. Needs --published-url',
    },
    publishedUrl: {
      type: 'string',
      description: 'Where --publish puts the build, such as https://, s3:// or gs://. {name} and {version} are filled in. Studio links the build to it',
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
