/**
 * Environment variables the Kubb packages read. The root `tsconfig.json` includes this file, so
 * every package sees the same types. Keep it in sync with the table in
 * `docs/5.x/reference/commands/index.md`.
 */
declare global {
  namespace NodeJS {
    interface ProcessEnv {
      /**
       * Set by the host tool or the user. Kubb does not set it and does not rely on it.
       */
      NODE_ENV?: 'development' | 'production' | 'test'

      /**
       * Standard opt-out flag used by many developer tools to disable telemetry.
       * Set to "1" or "true" to disable Kubb CLI telemetry.
       * @see https://consoledonottrack.com
       * @example "1"
       */
      DO_NOT_TRACK?: string

      /**
       * Kubb-specific flag to disable telemetry.
       * Set to "1" or "true" to disable Kubb CLI telemetry.
       * @example "1"
       */
      KUBB_DISABLE_TELEMETRY?: string

      /**
       * Set to "1" or "true" to turn on source maps in CLI stack traces. Slows startup.
       * @example "1"
       */
      KUBB_DEBUG?: string

      /**
       * Folder for the update check and the Studio credentials, worker state, and log.
       * @default "~/.kubb"
       */
      KUBB_HOME?: string

      /**
       * Registry base URL for `kubb init`, `add`, `update`, `list`, and `remove`. Use `https://`,
       * or `http://` only for `localhost`, `127.0.0.1`, or `[::1]`.
       * @default "https://kubb.dev/registry"
       */
      KUBB_REGISTRY?: string

      /**
       * Organization CI API key for `kubb studio snapshot`, the default for `--token`.
       */
      KUBB_TOKEN?: string

      /**
       * One-time pairing code from the `kubb_studio_connect` MCP tool. Pairs without a browser.
       */
      KUBB_STUDIO_PAIRING_CODE?: string

      /**
       * How many recent generations the Studio agent keeps.
       * @default "8"
       */
      KUBB_AGENT_MAX_GENERATIONS?: string

      /**
       * Size cap in MB for the generations the Studio agent keeps.
       * @default "100"
       */
      KUBB_AGENT_MAX_GENERATIONS_MB?: string

      /** Enables CI-specific behavior, such as plain output and no update check. */
      CI?: string

      // CI environment detection variables
      /** Set by GitHub Actions */
      GITHUB_ACTIONS?: string
      /** Set by GitLab CI */
      GITLAB_CI?: string
      /** Set by Bitbucket Pipelines */
      BITBUCKET_BUILD_NUMBER?: string
      /** Set by Jenkins */
      JENKINS_URL?: string
      /** Set by CircleCI */
      CIRCLECI?: string
      /** Set by Travis CI */
      TRAVIS?: string
      /** Set by TeamCity */
      TEAMCITY_VERSION?: string
      /** Set by Buildkite */
      BUILDKITE?: string
      /** Set by Azure Pipelines */
      TF_BUILD?: string
    }
  }
}

export {}
