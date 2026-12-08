# kubb.runner

## 1.4.0

### Minor Changes

- [#1536](https://github.com/kubb-labs/platform/pull/1536) [`2c2d87d`](https://github.com/kubb-labs/platform/commit/2c2d87d8bb6952fa0766a91c5f1df0b4323221c8) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The free sandbox now runs in your browser at `/sandbox`, with no account and no install.

  - Keeps a pasted spec and the generated files on your device: Studio's server never sees them.
  - Retires the shared `sandbox` and `global` agent kinds. Migration `0043_retire_shared_agents` deletes those agents and their jobs.
  - Removes `KUBB_AGENT_TYPE` from `kubblabs/kubb-agent`: the image always pairs as a Docker agent.

## 1.3.0

### Minor Changes

- [#1358](https://github.com/kubb-labs/platform/pull/1358) [`e41d1dd`](https://github.com/kubb-labs/platform/commit/e41d1dd4c2b34e7d844d1abccc81a071f7b92e3c) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent now runs the latest Kubb plugins, including `@kubb/plugin-client`, `@kubb/plugin-fetch`, and `@kubb/plugin-axios` 6.0. A config that uses `@kubb/plugin-client` with its own client module needs the [v6 migration](https://kubb.dev/extensions/kubb-labs/plugin-client/guides/migrate-to-v6) before it generates again.

### Patch Changes

- [#1496](https://github.com/kubb-labs/platform/pull/1496) [`97fb2aa`](https://github.com/kubb-labs/platform/commit/97fb2aa89bd0be1d17e74e0ea772b93d314ec0e8) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent declares `@kubb/renderer-jsx`, which loading a JSX config needs, and drops 13 plugins it never loaded.

- [#1496](https://github.com/kubb-labs/platform/pull/1496) [`97fb2aa`](https://github.com/kubb-labs/platform/commit/97fb2aa89bd0be1d17e74e0ea772b93d314ec0e8) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Agent logs show the whole error message again, with only the token masked.

  ```diff
  - [agent:reauth] Could not refresh the agent token message="The oper…eout"
  + [agent:reauth] Could not refresh the agent token message="The operation was aborted due to timeout"
  ```

- [#1371](https://github.com/kubb-labs/platform/pull/1371) [`0aa0c93`](https://github.com/kubb-labs/platform/commit/0aa0c933e5e484621c0646fe2d13701e54a03ffc) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - A `KUBB_AGENT_TYPE=sandbox` agent now tells the Kubb runtime it is a sandbox itself, so Studio can read what it generated there. Studio's own sandbox flag can no longer grant those reads.

- [#1391](https://github.com/kubb-labs/platform/pull/1391) [`2b90395`](https://github.com/kubb-labs/platform/commit/2b90395ccf2b93ebf493315b69ba90d8ba2a84e4) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - - Studio stores the key an agent pairs with and asks it to sign the connect handshake and every token refresh.
  - The Docker agent creates its key at pairing and refreshes through `@kubb/studio`.
  - Agents paired earlier keep working without a key until they pair again.

- [#1496](https://github.com/kubb-labs/platform/pull/1496) [`97fb2aa`](https://github.com/kubb-labs/platform/commit/97fb2aa89bd0be1d17e74e0ea772b93d314ec0e8) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The package refresh at container start now updates the project in `KUBB_AGENT_ROOT`, not always `/kubb/agent/data`.

- [#1464](https://github.com/kubb-labs/platform/pull/1464) [`30e92b0`](https://github.com/kubb-labs/platform/commit/30e92b0450c3feff48b46f9d4d0d6ad06cf92a94) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent runs on Kubb 5.28.2 and refreshes its token through `renewAgentToken` from `@kubb/studio`, which replaces `refreshAgentToken`. Nothing changes for a running agent.

- [#1380](https://github.com/kubb-labs/platform/pull/1380) [`e186422`](https://github.com/kubb-labs/platform/commit/e186422c3e6ff39d552b6a82c23ede0679b16fd7) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - A leaked agent token now stops working.

  - Tokens rotate: managed agents on every restart, Docker agents once a day.
  - Agent settings have a Rotate token action.
  - A second process can no longer take over a connected CLI or managed agent.
  - Owners and admins get an "Agent security" email for a new process, a refused takeover, or a rotated token.
  - Event streams and editor rooms close when a session or membership ends.

- [#1517](https://github.com/kubb-labs/platform/pull/1517) [`b33f910`](https://github.com/kubb-labs/platform/commit/b33f910617ddee38d8494d69c8c17ca8834afc31) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Update dependencies to their latest releases.

  - Studio moves to capnweb 0.13.1, the version the agent already runs, and to `@polar-sh/better-auth` 3.0.0.
  - The agent image installs `@kubb/plugin-ts` 6.0.4 and `tinyexec` 1.4.0.
  - `@kubb/ui` highlights code with `@pierre/highlights` 0.6.0.

- [#1343](https://github.com/kubb-labs/platform/pull/1343) [`4f667ee`](https://github.com/kubb-labs/platform/commit/4f667eea953523f67ce740d5b5c685470542bf90) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent now runs Kubb 5.18.0, which adds support for OpenAPI 3.1 and OpenAPI 3.2.

- [#1350](https://github.com/kubb-labs/platform/pull/1350) [`551a45b`](https://github.com/kubb-labs/platform/commit/551a45bb064e62a7e2b2ca8a57cb22ad2d5859aa) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent now runs Kubb 5.18.6.

- [#1367](https://github.com/kubb-labs/platform/pull/1367) [`40652d8`](https://github.com/kubb-labs/platform/commit/40652d89293b45d117a64ef4eae8cc31abdd524c) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent now runs Kubb 5.19.0.

- [#1386](https://github.com/kubb-labs/platform/pull/1386) [`c5f81a6`](https://github.com/kubb-labs/platform/commit/c5f81a66dd36ed4110131e81f3458ebe25605367) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - - Update Kubb to 5.19.2.

- [#1447](https://github.com/kubb-labs/platform/pull/1447) [`ac9a551`](https://github.com/kubb-labs/platform/commit/ac9a551486ffe55d306c6858d720c7480fff6865) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - - Update Kubb to 5.27.0.

- [#1452](https://github.com/kubb-labs/platform/pull/1452) [`9c31338`](https://github.com/kubb-labs/platform/commit/9c313384d83b9824079cfb5d07e3164d5b9f3f2f) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - - Update Kubb to 5.28.0, and each Kubb plugin to its latest release. `@kubb/plugin-ts` moves to 6.0.0, with `operations: 'export'` so Studio's generated client keeps its operation types.

- [#1489](https://github.com/kubb-labs/platform/pull/1489) [`353b4d3`](https://github.com/kubb-labs/platform/commit/353b4d37d021fe175b361819b4bc08d5b5bf3109) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Update Kubb to 5.28.6.

  - Build the agent image on Kubb 5.28.6 instead of 5.28.0.

- [#1504](https://github.com/kubb-labs/platform/pull/1504) [`777abe4`](https://github.com/kubb-labs/platform/commit/777abe4e27bbea5b914278138af95de358a87168) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Update Kubb to 5.29.0.

  - Build the agent image on Kubb 5.29.0 instead of 5.28.6.

## 1.2.3

### Patch Changes

- [#1318](https://github.com/kubb-labs/platform/pull/1318) [`38a65de`](https://github.com/kubb-labs/platform/commit/38a65de5a27925ef5f02a0d6efdb150488d9bbab) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent now runs Kubb 5.16.0. It reads the OpenAPI 3.2 streaming fields, so `text/event-stream`, JSON Lines and NDJSON responses get typed items. A union of a plain scalar and an enum keeps its enum values, such as `(string & {}) | 'gpt-a' | 'gpt-b'`, instead of becoming a plain `string`.

## 1.2.2

### Patch Changes

- [#1312](https://github.com/kubb-labs/platform/pull/1312) [`5e98e1b`](https://github.com/kubb-labs/platform/commit/5e98e1b34458c031cd03ab662a5a14946f589caa) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent now runs Kubb 5.15.4. Enums with a `format`, such as `type: integer, format: int32`, generate a union of their values instead of a plain `number`, and enum values outside the schema's `minimum`, `maximum` or `multipleOf` are dropped. JSON specs parse about ten times faster.

## 1.2.1

### Patch Changes

- [#1293](https://github.com/kubb-labs/platform/pull/1293) [`5f3efc3`](https://github.com/kubb-labs/platform/commit/5f3efc39eb53d4c28e2a259d53d4736b32d93719) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Saving output options in the Studio editor works again. The agent now runs Kubb 5.15.3, which accepts the `set-output` and `remove-output` config edits that the editor sends.

## 1.2.0

### Minor Changes

- 7334793: The Docker image now bakes in only `kubb` and `@kubb/plugin-ts`. Set `KUBB_AGENT_ALLOW_INSTALL=true` to let Studio add other plugins with `kubb add`.

### Patch Changes

- c1a845f: Add `KUBB_AGENT_ALLOW_REMOVE` so Studio can remove extensions with `kubb remove`.
- 59607e7: When the agent cannot load `kubb.config.ts`, Studio now shows why, such as a plugin import that is not installed, instead of only "Config failed loading".
- d53f8a0: Pin the image's Kubb packages in `apps/agent/data/package-lock.json` and install them with `npm ci`. The image used to install `@latest` in a cached layer, so it kept an older `@kubb/studio` and Save failed with `unknown operation "set-input"`. The `KUBB_PACKAGES` build arg is removed: Studio adds other plugins with `kubb add`.
- 87b6414: Add `git` to the agent image, so a managed agent can fetch a spec from a public git repository. The image now runs on `node:22-slim` instead of distroless.
- c1a845f: Redeploy managed agents onto the latest agent image every week.
- c1a845f: A new agent image updates only kubb and the core packages, so plugins keep their versions. A sandbox agent updates its extensions on each start.
- 85b16dc: Run Kubb 5.13.1 in the agent image.
- ed1a28d: Install plugins that Studio adds in the Docker image. `kubb add` saved them as devDependencies, which npm skipped under `NODE_ENV=production`, so the config failed to load and Studio returned 503 for the agent.

  When the config fails to load, the agent now logs the reason under `agent:config`. Studio logs `agent:connect` with the agent's hash when an agent fails to connect.
- 7ba7ed6: Managed agents can add plugins and save their config. New ones keep the project on a volume, so a saved `kubb.config.ts` survives a restart. The agent image installs its packages in the project with a lockfile, so adding a plugin installs only that plugin, and an image upgrade refreshes the volume on start.
- 8a54aee: A managed agent keeps its input. Save now also stores the pasted document, URL, or git file on the agent's disk, so Generate keeps using it after a reload or restart. The new `KUBB_AGENT_ALLOW_SAVE_INPUT` permission is off by default and on for managed agents. A managed agent needs the Kubb release that ships `allowSaveInput`.
- 7ba7ed6: Add extensions from the kubb.dev registry inside the editor. Add runs `kubb add` on the agent and needs `KUBB_AGENT_ALLOW_INSTALL`.
- 7ba7ed6: Update installed plugins from the editor, in Add extensions or on the plugin's own pane. Update runs `kubb update` on the agent and needs `KUBB_AGENT_ALLOW_UPDATE`. The gear next to Generate is gone; use Config.

## 1.1.0

### Minor Changes

- 0cb94f9: Add `KUBB_AGENT_ALLOW_READ_AST` to let Studio read the parsed spec. `KUBB_AGENT_ALLOW_READ` now covers only generated files. Needs the `@kubb/studio` release that adds `allowReadAst`.
- 0dd0ddd: Add `KUBB_AGENT_TOKEN` and `KUBB_AGENT_SLUG`. With a token set, the agent connects without pairing and exits when Studio rejects it, so Studio can host managed agents that nobody approves a code for.

### Patch Changes

- 8deb8e9: Preinstall `@kubb/plugin-client` in the agent image.
- 22d27de: Reload a `kubb.config.js` or `.mjs` after Studio saves it, instead of serving the config loaded on boot.
- 720c125: Use the editor's built-in language detection for generated files, including TypeScript, JSX, and Markdown. Simplify agent configuration, skill reference rendering, and shared search types.
- 1675a49: Support a `kubb.config.ts` that exports several configs. The agent reports every entry, the Config panel switches between them with a picker that shows each entry's input and output, every entry's plugins are editable, and Generate, the file explorer, and the diff follow the selected entry.

## 1.0.2

### Patch Changes

- c12f59b: Run the Docker agent on `connectAgent` from `@kubb/studio`, with one WebSocket to Studio and no registration request. Needs Kubb 5.6.1 from kubb-labs/kubb#4225.

  - Keep credentials and the machine secret in the same files under `~/.kubb/cache` through `kubbStorage` from `@kubb/core`, so existing volumes keep working. The folder gets mode 0700.
  - Use `KUBB_AGENT_SECRET` only as the machine id sent when pairing. Connecting no longer checks it.

## 1.0.1

### Patch Changes

- [#805](https://github.com/kubb-labs/platform/pull/805) [`03d1630`](https://github.com/kubb-labs/platform/commit/03d1630c02a19e1220b8557f4a731863385b7433) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Update dependencies to their latest minor and patch versions.

## 1.0.0

### Major Changes

- [#734](https://github.com/kubb-labs/platform/pull/734) [`12a52bf`](https://github.com/kubb-labs/platform/commit/12a52bfed1b23e7ec931d58e0c4d8e97fdf8de64) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Studio and every agent now speak the single-connection protocol from ADR-0003. This is a breaking
  release: an agent build older than this release cannot connect, and a Docker agent must switch
  `KUBB_AGENT_POOL_SIZE` to `KUBB_AGENT_MAX_CONCURRENT` before it upgrades.

  - Each agent process opens exactly one WebSocket to Studio and advertises a capacity
    (`maxConcurrent`) at `POST /api/agent/connect` instead of a fixed
    pool of sessions opened at boot. Studio multiplexes job leases and file/config commands over that
    one connection through an in-process broker (`server/agentLink/`), queuing work past capacity
    instead of returning 503.
  - The socket moves to one shared endpoint, `GET /api/agent/socket`, authenticated by bearer token
    plus an `x-kubb-instance-id` header. `POST /api/agent/sessions` and per-session routes are
    removed; `POST /api/agents/{id}/disconnect` closes every connection an agent holds.
  - The `agent_session` table and `agent.pool_size` column are dropped. Connections live in an
    in-memory registry for the lifetime of the process, which assumes Studio runs as a single
    replica, same as the RPC map already did.
  - Version compatibility is now a semver floor (`5.3.17`, the kubb release that shipped this
    protocol) against the version the agent host reports, instead of a `@kubb/core` major-version
    proxy. A `kubb studio` CLI older than the floor is closed with code 4003 once its `connect()`
    handshake reports its version; an agent from before this release fails earlier, with 400 at
    register, since it doesn't send `instanceId` or `capacity`.
  - Jobs on a shared agent (sandbox, global) are private to whoever queued them everywhere: reading a
    job, canceling it, its file list, its snapshot, and its `job:updated` events all check the viewer
    now, not just the organization.

  Docker agents and the hosted sandbox must set `KUBB_AGENT_MAX_CONCURRENT` (replacing
  `KUBB_AGENT_POOL_SIZE`, default `1`). See `ARCHITECTURE.md`, `apps/kubb.studio/ARCHITECTURE.md`, and `apps/agent/ARCHITECTURE.md`
  for the full protocol.

### Minor Changes

- [#750](https://github.com/kubb-labs/platform/pull/750) [`2628895`](https://github.com/kubb-labs/platform/commit/262889553686ce9179a44ff6511ab145d3048912) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - `KUBB_AGENT_MAX_CONCURRENT` now controls how many separate OS processes this container runs for the agent, instead of a `maxConcurrent` sent to Studio. Each process holds its own connection and, per `@kubb/studio`'s own one-job-per-process limit, takes exactly one job at a time — so this is how a container gets more job slots without another container or another token. The first process pairs (or reuses the stored token) and spawns the rest once it holds credentials, so only one process ever asks to be paired; a replica that exits unexpectedly is restarted. Every process now reports `capacity: { maxConcurrent: 1 }`, which is always true of it. The default (`1`) keeps today's behavior: one process, one slot.

- [#713](https://github.com/kubb-labs/platform/pull/713) [`c1e7902`](https://github.com/kubb-labs/platform/commit/c1e7902bc0b73837327d2d11229d9c9db1a002d6) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Connect through `@kubb/studio`'s `runConnection` and `pairAgent`, the same loop `kubb studio` uses, instead of the agent's own pairing and reconnect code. The container logs now show connection retries and "Could not reach Kubb Studio" while waiting for approval, and a refused permission names the `KUBB_AGENT_ALLOW_*` variable that grants it.

### Patch Changes

- [#680](https://github.com/kubb-labs/platform/pull/680) [`bb93f11`](https://github.com/kubb-labs/platform/commit/bb93f11c6c89bd0fdcd19b4eb66146c27183e1ad) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Tag every added, changed, and removed file after a run, and show an inline diff against the
  previous run.

  - The editor used to guess tags by comparing the contents of files you happened to open, so an
    unopened change got no tag, an unchanged file could show as added, and removed files never
    appeared. Tags now come from the agent itself (`@kubb/studio` 5.3.12,
    kubb-labs/kubb#4086), so every file gets the right tag whether or not it was opened.
  - The explorer header shows "+N added", "N changed", and "N removed" pills, each file gets an
    A/M/D badge, and removed files stay in the tree, dimmed and struck through. A toggle narrows the
    tree to changed files only.
  - Opening a changed file shows an inline red/green diff against the previous run by default, with
    a Diff/File toggle. A removed file shows its old contents diffed against empty.
  - `POST /api/agents/:id/files` takes `revision: 'previous'` to read the previous run's contents.
  - Tags and the previous side of a diff only show when the agent's previous run belongs to the same
    organization, and on a sandbox agent to the same user. A sandbox pool session runs other users'
    jobs in between, so without this check a diff could expose another user's generated files.

- [#683](https://github.com/kubb-labs/platform/pull/683) [`6fb1252`](https://github.com/kubb-labs/platform/commit/6fb1252f890e307c0396c8dc6b6f55dd890acd62) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Make the landing and features pages match what Studio and the agents do.

  - The Docker image now pre-installs `@kubb/plugin-swr`. Studio's plugin list and the landing page
    both offer SWR, but the Docker and sandbox agents could not load it.
  - Review copy mentions removed files, the diff against the previous run, and the changed-files
    filter.
  - Teams copy no longer says you can invite someone as owner. Invitations only offer admin or member.
  - The Snapshots page shows the expiry date, not the days left, and notifications cover finished
    generations and new snapshots, not generation sessions starting or ending.

- [#754](https://github.com/kubb-labs/platform/pull/754) [`8254b7f`](https://github.com/kubb-labs/platform/commit/8254b7f8420917c2da88bcc3b06566c5dc763187) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Remove `allowInput`/`KUBB_AGENT_ALLOW_INPUT` and the "Accept input spec from Studio" permission row. Only a sandbox agent can ever generate from an OpenAPI spec sent by Studio; every other agent always reads its spec from disk, so the input pane is read-only unless the connected agent is a sandbox.

- [#776](https://github.com/kubb-labs/platform/pull/776) [`6a14b95`](https://github.com/kubb-labs/platform/commit/6a14b95e4d77a6d64ed9939ddaf180f76ce55291) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Run the Docker agent with a small Node host instead of Nitro, preserving pairing, cache volumes, health checks, monitoring, and replica behavior. Fix the Compose healthcheck to use the configured port and install native dependencies for the distroless runtime.

- [#765](https://github.com/kubb-labs/platform/pull/765) [`3f93818`](https://github.com/kubb-labs/platform/commit/3f938180ebf210fb3494768c9f0a63d7e230166b) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Release agent replicas safely after unexpected exits, protect job leases when persistence fails, and reserve snapshot quota while snapshots are generated. Keep editor results scoped to the selected agent.

## 0.3.0

### Minor Changes

- [#574](https://github.com/kubb-labs/platform/pull/574) [`d640803`](https://github.com/kubb-labs/platform/commit/d640803a45f762c525c7ab3572047661d661b14e) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The editor no longer receives generated source with every run. `kubb:generation:end` now carries
  no files (kubb-labs/kubb#4059 empties it upstream), so the file tree comes from `kubb:build:end`
  instead, and opening a tab fetches that one file with a new `studio:files` request. The agent
  refuses it unless the connected host was granted `allow-read` (`--allow-read` on `kubb studio`,
  `KUBB_AGENT_ALLOW_READ=true` on the Docker image), a fifth permission alongside the four the
  Permissions card on the agent detail page already showed. A sandbox or global agent always grants
  it, since its output is the only thing it has.

  Snapshot creation reads peer dependency metadata from the `agent:snapshot` reply now, not from
  `kubb:generation:end`: the agent already resolves it while packing, so nothing sends it twice.
  `createSnapshot` still refuses on a missing dependency the agent does not bundle itself, only a
  step later than before.

  Requires an agent running `@kubb/studio` 5.3.5 or later.

- [#578](https://github.com/kubb-labs/platform/pull/578) [`9f4263c`](https://github.com/kubb-labs/platform/commit/9f4263c7ba7ee027d477c9da4151e9cb197a9767) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Replace the shared JSON socket protocol with typed Cap'n Web RPC. Browser generation, config saves,
  file reads, cancellation, and live progress now use authenticated HTTP and scoped SSE endpoints.

  Requires the matching breaking `@kubb/studio` release. Legacy agents are not supported.

### Patch Changes

- [#584](https://github.com/kubb-labs/platform/pull/584) [`1c2dd4b`](https://github.com/kubb-labs/platform/commit/1c2dd4b221e1076f015bb808669bc41df4e0a9a6) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Trace the agent flow by agent slug and organization slug, and link it to a person in PostHog.

  - Every log line in the flow carries `agentSlug` and `organizationSlug`. Two lines that logged a
    raw session id, a bearer secret, no longer do.
  - Log tags follow one rule, `domain:action`, so `ws:session` and `rpc:agent` become
    `agent:connected` and `agent:rpc`.
  - A console line and a PostHog event, keyed on the Better Auth user uuid and carrying the agent's
    `agentType`, now come from the same call at each lifecycle moment.
  - The `kubblabs/kubb-agent` image logs in Studio's `[tag] message key="value"` shape and knows its
    own slug.

- [#428](https://github.com/kubb-labs/platform/pull/428) [`2097ecf`](https://github.com/kubb-labs/platform/commit/2097ecfed712e7851c18ca022ddae7ae927cd20e) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Pass the agent's four permissions to `@kubb/studio` as one `permissions` object, which is the
  shape `createClient` takes from kubb-labs/kubb#3985 on. The environment variables and what each
  one grants are unchanged.

- [#427](https://github.com/kubb-labs/platform/pull/427) [`20dcea0`](https://github.com/kubb-labs/platform/commit/20dcea0b9920773f524d37598848a31403cd97d0) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Handle Studio's reauthentication callback: on a background token rejection, clear the stored
  credential, pair again without a restart, and reconnect once approved. A pairing code that expires
  before approval is replaced automatically, at a bounded rate.

- [#451](https://github.com/kubb-labs/platform/pull/451) [`cfde2cf`](https://github.com/kubb-labs/platform/commit/cfde2cf94e517a4122233cc5da8a2f247b56e9d6) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Fix the `kubb` storage mount (pairing credentials, machine secret) being frozen to the build
  machine's home directory instead of the one the agent actually runs on. `nitro.config.ts`
  serialized `storage` into the built bundle as a literal, so the mount and the credential file's
  permission fix disagreed on the path at runtime. It is now mounted at boot from a runtime plugin
  instead, so a Docker container or the desktop app's local agent reads and writes credentials from
  its own home directory.

- [#561](https://github.com/kubb-labs/platform/pull/561) [`cadc4fe`](https://github.com/kubb-labs/platform/commit/cadc4fedf696e2f2c0d09d29bc75fab4ebf7bd13) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Set `NITRO_SHUTDOWN_TIMEOUT=8000` as the image's default and `stop_grace_period: 10s` in
  `docker-compose.yaml`, so a redeploy that sends `SIGTERM` (a normal `docker stop`, including what
  Dokploy and similar platforms do) gets a bounded window to send a clean `agent:disconnect` before
  exiting on its own, rather than running until Docker's `SIGKILL` cuts it off. A hard kill
  (`SIGKILL` sent directly, or a shorter grace period than this) still can't be caught by any
  process, so no disconnect message goes out in that case, but Studio still notices within moments
  because the socket itself closes.

- [#497](https://github.com/kubb-labs/platform/pull/497) [`bc4e896`](https://github.com/kubb-labs/platform/commit/bc4e896131340b0f3757e92ee1b47d8f45ca0bec) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Move CLI and Docker agent pairing from a modal on `/agents` to its own `/connect` page.

  - `kubb studio login` and the `kubb-agent` image now open `/connect?user_code=...`. The page reads
    the code, works out whether it came from the CLI or from Docker, and shows the matching steps
  - `/agents` lost its Connect button, both in the header and in the empty state. The CLI and the
    agent open the connect page themselves, so the button had nothing left to do
  - The connect page warns up front when the organization has used every agent its plan allows,
    instead of silently disabling the old button

  The desktop app's session handoff moved from `/handoff` to `/connect/desktop`, so every way of
  connecting to Studio now lives under one path. `/handoff` is gone: a desktop build that still
  opens it cannot sign in until it ships the new URL.

## 0.2.0

### Minor Changes

- [#402](https://github.com/kubb-labs/platform/pull/402) [`f67bcaf`](https://github.com/kubb-labs/platform/commit/f67bcaf8e8c65d094d7ad73c9ac2c522641d4f08) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Let `kubb studio` connect a developer's own project to Studio, and move the agent runtime into
  `@kubb/studio`.

  Pairing is an RFC 8628 device authorization grant, served by better-auth's
  `device-authorization` plugin: the CLI shows a code, you approve it in the browser at `/pair`, and
  the CLI collects an agent token from `POST /api/agent/token`. No token to copy, no Docker
  image, no pinned plugin set.

  A paired machine is stored as a new `cli` agent type. It is owned by the approving organization and
  subject to every ownership check, but any signed-in member can pair one and it does not count
  against the tier agent limit. One agent exists per machine per organization, so pairing again
  rotates the token rather than adding an agent.

  The agent app now runs on `@kubb/studio` instead of its own copy of the runtime, and Studio
  imports its WebSocket message types straight from `@kubb/studio/protocol`, so the protocol has one
  definition instead of two that had already drifted.

  The API is now grouped by who calls it, so the two audiences no longer share one namespace.
  `/api/agents` is the collection a signed-in user manages, `/api/agent` is the calling agent
  describing itself, and `/api/license` is a self-hosted Studio talking to the hosted one. Ordinary
  CRUD now rides the HTTP method instead of a path segment, so `POST /api/agent/create`,
  `GET /api/agent/list` and `POST /api/agent/{id}/delete` become `POST`, `GET` and `DELETE` on
  `/api/agents`, and `GET /api/agent/active` becomes `GET /api/agents?status=connected`.
  `POST /api/spec` is now `GET /api/specs/{name}`, and `POST /api/validate` is
  `POST /api/license/activate`.

  These renames are breaking for anything that talks to Studio from a separate deployment. Restart
  every `kubblabs/kubb-agent` container after this release: an older image still calls
  `POST /api/agent/session/create` and cannot open a session without it. A self-hosted Studio needs
  the new image too, since it calls `POST /api/validate` on boot and shuts down when that returns
  404.

  Also fixes a cross-tenant leak that the new agent type would have opened: agent visibility,
  pool-size updates, and machine-token binding tested for "not a `user` agent" to mean shared
  infrastructure, which is only true while every non-`user` type is unowned. These now name the
  shared types explicitly.

- [#402](https://github.com/kubb-labs/platform/pull/402) [`f67bcaf`](https://github.com/kubb-labs/platform/commit/f67bcaf8e8c65d094d7ad73c9ac2c522641d4f08) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Add `KUBB_AGENT_ALLOW_CONFIG_EDIT`, which lets Studio change plugin options in the agent's Kubb
  config. It defaults to `false` and, like the other permissions, is granted on its own.

  It is deliberately separate from `KUBB_AGENT_ALLOW_WRITE`. That one covers files the agent
  generates, which are disposable and usually gitignored. This one edits a file someone maintains by
  hand, so granting output writes does not grant it. A sandbox agent never gets it at all, having no
  project of its own to edit.

  The agent's permissions panel now lists it, alongside `allowExec`, which the panel had been
  omitting since it was added.

- [#402](https://github.com/kubb-labs/platform/pull/402) [`f67bcaf`](https://github.com/kubb-labs/platform/commit/f67bcaf8e8c65d094d7ad73c9ac2c522641d4f08) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Move the agent's cache to `~/.kubb`, the same path the `kubb` CLI already uses.

  The paired credentials, machine secret, and session cache now live at `/home/kubb/.kubb/cache`
  (`HOME` is set explicitly in the image) instead of `/kubb/agent/.kubb/cache`. This lines the Docker
  agent up with the CLI's own `~/.kubb`, so a container can bind-mount a host's real `~/.kubb/cache`
  to share one paired identity with a `kubb studio login` on the same machine.

  Upgrading: update the `agent_kv` volume's mount target from `/kubb/agent/.kubb/cache` to
  `/home/kubb/.kubb/cache` in your compose file or `docker run` command. An agent pointed at the old
  path finds nothing there and asks to be paired again.

- [#402](https://github.com/kubb-labs/platform/pull/402) [`f67bcaf`](https://github.com/kubb-labs/platform/commit/f67bcaf8e8c65d094d7ad73c9ac2c522641d4f08) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Pair every agent instead of handing it a token.

  The Docker image no longer takes `KUBB_AGENT_TOKEN`. On its first start it prints a pairing code to
  its logs and waits for an admin to approve it under Settings → Agents → Add agent. The token it
  collects is stored in `/kubb/agent/.kubb/cache` with mode 0600, so later starts reconnect on their
  own and no plaintext token is ever copied into an env var, a compose file, or a startup log.
  `KUBB_AGENT_TYPE` (`user` or `sandbox`, default `user`) decides what the instance registers as.

  Studio no longer mints tokens. `POST /api/agents` is gone, along with the Create Agent form and the
  shown-once token dialog, and Studio no longer provisions a global sandbox agent on its own boot. An
  agent exists only because a machine asked and a person approved. Listing, renaming, revoking, and
  killing a session are unchanged.

  Approving an agent is admin-only, on `GET /api/agent/pairing` and `POST /api/agent/pairing`.
  `kubb studio login` is untouched: a member still pairs their own machine through the device
  authorization endpoints, and a new auth hook keeps agent codes out of those endpoints, which have no
  admin check of their own.

  The global sandbox is now an admin's choice. Pairing produces an ordinary sandbox, and
  `POST /api/agents/{id}/promote` makes one of them the agent every organization reaches. A deployment
  has at most one, and promoting is also how it gets a new one when the machine holding the old one is
  gone.

  Upgrading: restart every `kubblabs/kubb-agent` container after this release and approve it once. An
  existing agent keeps working until its container is recreated, but there is no longer any way to
  issue a replacement token by hand. Drop `KUBB_AGENT_TOKEN` from your `.env` and add
  `KUBB_AGENT_TYPE`.

## 0.1.1

### Patch Changes

- [#369](https://github.com/kubb-labs/platform/pull/369) [`1287cf8`](https://github.com/kubb-labs/platform/commit/1287cf8a00169e90383cafcc4d2db4c19416fbd2) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Fix the `kubb:generation:end` WebSocket handler and `scopeStorage()` calling the old `Storage.getKeys`/`getItem` methods, which `kubb@5.0.0-beta.109` renamed to `readKeys`/`readItem`. Every generation run threw inside the hook listener right after the build finished, even though the build itself succeeded.

## 0.1.0

### Minor Changes

- [#343](https://github.com/kubb-labs/platform/pull/343) [`109eec0`](https://github.com/kubb-labs/platform/commit/109eec0ee48bd87e6f5c66abcb0a5f8df65a9c6a) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - The agent no longer reads `KUBB_AGENT_ALLOW_ALL`. Grant each permission on its own instead: set `KUBB_AGENT_ALLOW_WRITE=true` to let the agent write generated files to disk, and `KUBB_AGENT_ALLOW_INPUT=true` to let it generate from the OpenAPI spec sent by Studio. If you relied on `KUBB_AGENT_ALLOW_ALL=true` to enable writes, switch to `KUBB_AGENT_ALLOW_WRITE=true`.

  Studio's agent panel now shows each permission separately, so you can see whether writing and generating from a Studio spec are allowed for the connected agent.

- [#325](https://github.com/kubb-labs/platform/pull/325) [`f33ca2a`](https://github.com/kubb-labs/platform/commit/f33ca2aeedada4ced4141c7342d43c113ba0c38c) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Kubb Studio now remembers the plugin options and OpenAPI spec you last used with a local agent. The agent saves them and replays them when you reconnect, so the UI comes back filled in. Your spec is left alone if the editor already has unsaved content.

  Set `KUBB_AGENT_ALLOW_INPUT=true` to let a local agent generate from the spec you edit in Studio instead of the one on disk. Saving is off for the shared sandbox and for pools of more than one session (`KUBB_AGENT_POOL_SIZE`), so no one picks up another user's config.

### Patch Changes

- [#315](https://github.com/kubb-labs/platform/pull/315) [`c69a574`](https://github.com/kubb-labs/platform/commit/c69a57436e262447688487539efba76579bd1511) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Give every agent connection a short readable slug (e.g. `perky-rules-tease`) stored on its session row and shared with the agent, then use it as the identifier across Studio and agent logs so a connection is easy to follow. Bring the agent's logging onto Studio's `tag + context` convention, add `logger.exception` (with cause-chain unwinding) to Studio so failures surface their underlying error, and type the shared `Button` component's `onClick` so inline `@click` handlers type-check.

- [#347](https://github.com/kubb-labs/platform/pull/347) [`d02575c`](https://github.com/kubb-labs/platform/commit/d02575cdf19643e731b31794b08e72ba26942e41) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Report only generated files to Studio at the end of a run. When the agent had write access (`KUBB_AGENT_ALLOW_WRITE=true`), the `kubb:generation:end` event derived its file list from `fsStorage().getKeys()`, which lists the agent's working directory. Studio's file tree then showed the agent's own source and omitted the generated output whenever it landed outside that directory. The event now scopes its list to the files Kubb actually generated, reading each by absolute path, so Studio shows the generated output and nothing else — matching the sandbox agent.

## 0.0.1

### Patch Changes

- [#249](https://github.com/kubb-labs/platform/pull/249) [`a649fc5`](https://github.com/kubb-labs/platform/commit/a649fc5c01ef8fbed45d02c34c289ae97e741199) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Fix out-of-order, duplicated, and negative-duration log lines in the Studio activity feed (e.g. two "N files written" lines back to back, or a "-1ms" duration) during generation. The agent had no guard against a second `generate` command starting while one was already running, so two concurrent runs would share the same WebSocket and their events interleaved with no way to tell the runs apart. A second `generate` command received while one is in progress is now ignored (with a warning logged and an error surfaced to Studio) until the first one finishes.

- [#246](https://github.com/kubb-labs/platform/pull/246) [`1212b76`](https://github.com/kubb-labs/platform/commit/1212b7650aaac10156be33df4afac3268d45f00f) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Fix Kubb Studio failing to connect to an agent that looks online, which mostly hit right after a new deploy. The agent now persists its fallback machine secret under `.kubb/cache` so its identity survives restarts, retries registration with backoff, and re-registers automatically when Studio rejects the machine token during session creation — a single failed startup registration no longer blocks session creation until a manual restart. The agent also announces its `connected` payload on every socket open (so a `connect` command sent while the agent was reconnecting is no longer lost) and terminates half-open sockets after two missed pongs so the reconnect loop can recover. On the Studio side, agent availability and session selection now require a ping within the last 90 seconds instead of trusting 24-hour session rows, the status badge shows green only inside that window, and the editor retries with fresh sessions before reporting a connection failure instead of hanging on a dead socket.

- [#244](https://github.com/kubb-labs/platform/pull/244) [`9db24bd`](https://github.com/kubb-labs/platform/commit/9db24bddce7244d4d0f951c77dc3a14ab9e5066f) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Add the missing `@kubb/plugin-*` packages (react-query, zod, axios, fetch, faker, msw, cypress, redoc, mcp, vue-query, barrel, plus `@kubb/ast`, `@kubb/cli`, `@kubb/parser-md`, and `unplugin-kubb`) as `devDependencies` of `kubb.agent`, matching the Docker image's `KUBB_PACKAGES` list. Previously only `@kubb/plugin-ts` was installed, so running the agent locally with `pnpm dev` (outside Docker) failed to load any other plugin, including `@kubb/plugin-zod`, with `Plugin "@kubb/plugin-zod" could not be loaded`.

  Add the `client` option to the React Query, Vue Query, and SWR plugin forms in Kubb Studio. This option was missing from the options UI entirely, so users with both `plugin-fetch` and `plugin-axios` enabled had no way to disambiguate which HTTP client the generated hooks call.

- [#238](https://github.com/kubb-labs/platform/pull/238) [`8ed3131`](https://github.com/kubb-labs/platform/commit/8ed3131d08086b9dfbbdddea0104422eb1e7c55f) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Fix `kubb.agent` failing to resolve `~/utils/logger.ts` when `getCosmiConfig` is loaded outside the Nitro build (e.g. in Vitest), by switching to a relative import like every other module in `server/utils`. Also give clear, actionable errors instead of a bare `Cannot find module`: when the configured `kubb.config.ts` itself is missing, and when the config exists but imports a `kubb`/`@kubb/plugin-*` package that isn't installed. Both the `KUBB_AGENT_ROOT`/`KUBB_AGENT_CONFIG` defaults and the packages a config imports are normally supplied by the `kubblabs/kubb-agent` Docker image (baked-in config, `KUBB_PACKAGES` build arg), so deploying straight from source (e.g. Dokploy without that image) needs both set up explicitly, which the README's new "Deploying from source" section documents.

- [#241](https://github.com/kubb-labs/platform/pull/241) [`e0a7ebe`](https://github.com/kubb-labs/platform/commit/e0a7ebe95cee6339da0e993c02d1d74f209359e4) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Expand the `KUBB_PACKAGES` Docker build arg (and matching `.env.example`) to install every published v5 `kubb`/`@kubb/*` package, pinned to `5.0.0-beta.80` to match the agent's own dependencies. This fixes plugins like `@kubb/plugin-zod` failing to load with `Plugin "@kubb/plugin-zod" could not be loaded` because they were simply never installed in the image, and adds the previously missing `@kubb/renderer-jsx` peer dependency. `@kubb/plugin-oas` (superseded by `@kubb/adapter-oas`) and `@kubb/plugin-swr` (still on an incompatible npm-published v4 line) are intentionally left out.

  Also stream errors thrown before generation starts (config loading, plugin resolution) to Kubb Studio over the WebSocket instead of only logging them server-side, so a failure like a missing plugin is now visible in the Studio UI rather than silent.

  Fix Studio-supplied adapter overrides crashing generation with `adapter.parse is not a function`. Adapter option overrides sent from Studio are JSON data, not a live adapter instance, so forwarding them unchanged as `config.adapter` replaced the real adapter (with its `parse`/`getImports`/`validate` functions) with a plain object. They're now merged into the disk config's adapter options and re-applied through the same `@kubb/adapter-<name>` factory.

- [#255](https://github.com/kubb-labs/platform/pull/255) [`e12d96f`](https://github.com/kubb-labs/platform/commit/e12d96fecf091b07b55d58c070f16aa9006a36ae) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Fix generation crashing with `Invalid value used as weak map key` when Studio sends options for a disk plugin that never sets an `options` field on its returned plugin object (for example `@kubb/plugin-barrel`). `mergePlugins` now falls back to `{}` before merging disk and Studio options instead of handing `mergeDeep` (and later Kubb core) an `undefined` base.

- [#152](https://github.com/kubb-labs/platform/pull/152) [`64f1705`](https://github.com/kubb-labs/platform/commit/64f1705d27dd771a54dbfd23d7061437b8efec44) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Remove `middleware` from the Studio/agent protocol following the `@kubb/core` change that drops the `Middleware` type and `Config.middleware`. The `JSONKubbConfig` wire type no longer carries a `middleware` array, `resolveMiddlewares` is removed from the agent, and the Studio plugin store replaces the `middlewareEnabled`/`toggleMiddlewareBarrel` pair with `barrelEnabled`/`toggleBarrel` backed by the `@kubb/plugin-barrel` plugin entry.

- [#192](https://github.com/kubb-labs/platform/pull/192) [`b1d0dbd`](https://github.com/kubb-labs/platform/commit/b1d0dbd10faf27b10fd649892498b43be4d55e4f) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Replace `@kubb/plugin-client` references with `@kubb/plugin-axios` and `@kubb/plugin-fetch`, now that the combined client package has been removed from the kubb ecosystem. Updates the Studio plugin registry, the kubb.dev site config and landing components, the agent package list, and the architecture docs.

- [#248](https://github.com/kubb-labs/platform/pull/248) [`1e637a9`](https://github.com/kubb-labs/platform/commit/1e637a9eed281cfc441b64acc2c59499b5542d7e) Thanks [@stijnvanhulle](https://github.com/stijnvanhulle)! - Show the agent version next to the Kubb version on an agent's overview, and bring the "Generate" button back next to "Configure" in the editor so you can generate from the view itself as well as from the plugins/options modal. The agent now reports both the `@kubb/core` version it generates with and its own package version in the `connected` payload. Also gives the Agents page the same top spacing as the Settings page and adds breathing room between the sidebar menu items.
