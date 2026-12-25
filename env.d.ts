declare global {
  namespace NodeJS {
    interface ProcessEnv {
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
       * "1" or "true" prints the telemetry payload to stderr and sends nothing.
       */
      KUBB_TELEMETRY_DEBUG?: string
      /**
       * "1" or "true" turns on source maps in CLI stack traces.
       */
      KUBB_DEBUG?: string
      /**
       * Folder for the update check and Studio state. Defaults to `~/.kubb`.
       */
      KUBB_HOME?: string
      /**
       * Registry base URL. Defaults to `https://kubb.dev/registry`.
       */
      KUBB_REGISTRY?: string
      /**
       * Organization CI API key for `kubb studio build`.
       */
      KUBB_TOKEN?: string
      /**
       * One-time pairing code from the `kubb_start_runner` MCP tool.
       */
      KUBB_STUDIO_PAIRING_CODE?: string
      /**
       * How many recent generations the Studio runner keeps. Defaults to 8.
       */
      KUBB_RUNNER_MAX_GENERATIONS?: string
      /**
       * Size cap in MB for the generations the Studio runner keeps. Defaults to 100.
       */
      KUBB_RUNNER_MAX_GENERATIONS_MB?: string

      /**
       * Enables CI-specific behavior, such as plain output and no update check.
       */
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
