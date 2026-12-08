declare global {
  namespace NodeJS {
    // Runtime environment
    interface ProcessEnv {
      NODE_ENV: 'development' | 'production' | 'test'

      /**
       * HTTP port the runner server listens on.
       * @default "3000"
       */
      PORT: string | undefined

      /**
       * Hostname the runner server binds to.
       * @default "0.0.0.0"
       */
      HOST: string | undefined

      /**
       * Root directory the runner uses for file resolution and code generation
       * output. Relative paths are resolved from `process.cwd()`.
       * @default process.cwd()
       * @example "./"
       */
      KUBB_RUNNER_ROOT: string | undefined

      /**
       * Path to the Kubb configuration file, relative to `KUBB_RUNNER_ROOT`.
       * @default "data/kubb.config.ts"
       */
      KUBB_RUNNER_CONFIG: string | undefined

      /**
       * Longest wait, in milliseconds, between reconnect attempts after an
       * unexpected WebSocket disconnect.
       * @default "30000"
       */
      KUBB_RUNNER_RETRY_TIMEOUT: string | undefined

      /**
       * When `"true"`, allows the runner to write generated files to disk
       * alongside `kubb.config.ts`.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_WRITE: string | undefined

      /**
       * When `"true"`, lets Studio change plugin options in the runner's `kubb.config.ts`.
       * Separate from `KUBB_RUNNER_ALLOW_WRITE`, which only covers generated output: this edits a
       * file someone wrote by hand, so it is granted on its own.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_CONFIG_EDIT: string | undefined

      /**
       * When `"true"`, lets Studio add an extension from the registry with `kubb add`, which
       * also adds a plugin to `kubb.config.ts`.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_ADD: string | undefined

      /** @deprecated Use `KUBB_RUNNER_ALLOW_ADD`. */
      KUBB_RUNNER_ALLOW_INSTALL: string | undefined

      /**
       * When `"true"`, lets Studio update installed extensions with `kubb update`, which leaves
       * `kubb.config.ts` alone.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_UPDATE: string | undefined

      /**
       * When `"true"`, lets Studio remove an installed extension with `kubb remove`, which also
       * edits `kubb.config.ts`.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_REMOVE: string | undefined

      /**
       * When `"true"`, lets Studio save the input spec it sends: a pasted document goes to `openapi.yaml`
       * and `input` in `kubb.config.ts` points to it, a URL, or a git file.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_INPUT_EDIT: string | undefined

      /** @deprecated Use `KUBB_RUNNER_ALLOW_INPUT_EDIT`. */
      KUBB_RUNNER_ALLOW_SAVE_INPUT: string | undefined

      /**
       * When `"true"`, lets the formatter, the linter, and `output.postGenerate` run after a
       * generation. Off by default because these can execute project-controlled commands.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_EXEC: string | undefined

      /**
       * When `"true"`, lets Studio read the source of files a generation produced. Without it a
       * session still reports which files it produced, but Studio shows no contents.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_READ: string | undefined

      /**
       * When `"true"`, lets Studio read the Kubb AST a generation parsed its input spec into. Separate
       * from `KUBB_RUNNER_ALLOW_READ`, which covers the generated files.
       * @default "false"
       */
      KUBB_RUNNER_ALLOW_READ_INPUT: string | undefined

      /** @deprecated Use `KUBB_RUNNER_ALLOW_READ_INPUT`. */
      KUBB_RUNNER_ALLOW_READ_AST: string | undefined

      /**
       * URL of the Kubb Studio instance the runner connects to.
       * Used as the base for WebSocket session URLs.
       * @default "https://kubb.studio"
       * @example "https://studio.example.com"
       */
      KUBB_STUDIO_URL: string

      /**
       * Stable machine identity the runner sends, hashed, when it pairs. Pairing again with the
       * same value rotates one runner's token instead of creating a second runner. When omitted, a
       * secret is generated and kept on the cache volume.
       * @example "550e8400-e29b-41d4-a716-446655440000"
       */
      KUBB_RUNNER_SECRET: string

      /**
       * Interval in milliseconds between heartbeat pings to Kubb Studio that keep
       * the WebSocket connection alive. `@kubb/studio` caps it at 60000.
       * @default "30000"
       */
      KUBB_RUNNER_HEARTBEAT_INTERVAL: string | undefined

      /**
       * How many separate OS processes this container runs for the runner. Each process opens its
       * own connection to Studio and takes exactly one job at a time — a process cannot run
       * generations concurrently with itself — so this is how many jobs the container as a whole
       * can run at once. The first process pairs (or reuses the stored token) and spawns the rest,
       * restarting any replica that exits unexpectedly.
       * @default "1"
       */
      KUBB_RUNNER_MAX_CONCURRENT: string | undefined

      /**
       * Set by the runner on every process it spawns for `KUBB_RUNNER_MAX_CONCURRENT`, to that
       * process's 1-based index among its siblings. Not meant to be set by an operator.
       * @default undefined
       */
      KUBB_RUNNER_REPLICA_INDEX: string | undefined

      /**
       * How many generations the runner keeps, so Studio can diff a run against an earlier one.
       * @default "8"
       */
      KUBB_RUNNER_MAX_GENERATIONS: string | undefined

      /**
       * Megabytes the kept generations may take together. A run above it keeps its file hashes only.
       * @default "100"
       */
      KUBB_RUNNER_MAX_GENERATIONS_MB: string | undefined

      /**
       * URL pinged every 5 minutes to signal the runner is still alive, for uptime
       * monitors such as Healthchecks.io or UptimeRobot. Leave unset to disable
       * the ping.
       * @example "https://hc-ping.com/your-uuid-here"
       */
      KUBB_RUNNER_HEARTBEAT_URL: string | undefined
    }
  }
}

export {}
