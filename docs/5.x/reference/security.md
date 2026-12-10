---
layout: doc
title: Security - Which files and hosts Kubb may read
description: Reference for the security option in kubb.config.ts. The read and net rules, the files Kubb always refuses, the trusted input, the proxy, and what a Kubb Studio runner allows.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Security
  icon: i-iconoir-shield-check
---

# Security

The [`security`](/docs/5.x/reference/configuration#security) option in `kubb.config.ts` sets which local files and hosts a spec's `$ref` may read. A refused file or host fails the run with [`KUBB_ACCESS_REFUSED`](/docs/5.x/reference/diagnostics#kubb-access-refused).

```ts [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  security: {
    read: { allow: ['../shared-schemas'], deny: ['fixtures/private/**'] },
    net: { allow: ['specs.corp.internal'], deny: ['*.example.org'] },
  },
})
```

The rules apply wherever Kubb runs, including CI and Kubb Studio runners. Without `security`, `kubb generate`, `kubb validate`, and `unplugin-kubb` read every file and host. A Kubb Studio runner always applies the [built-in rules](#built-in).

[Limit what a spec may read](/docs/5.x/how-to/recipes#security) has a config for each common case. [Permissions](/docs/5.x/reference/permissions) covers what Kubb Studio may do on the machine, such as writing files.

## The built-in rules {#built-in}

Once `security` is set, Kubb starts from these rules and adds the configured ones:

| Part         | Built-in rule                                                  |
| ------------ | -------------------------------------------------------------- |
| Files        | Inside the project `root`, and in the folder of a file `input` |
| Secret files | [Always refused](#secret-files)                                |
| File endings | `.json`, `.yaml`, `.yml`, `.md`                                |
| Hosts        | Public hosts only                                              |

## `read` {#read}

Which local files a `$ref` may read. `false` reads none, and `true` reads any folder and skips the file ending check.

| Setting           | Default                         | What it does                                                                                         |
| ----------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `read.allow`      | `['.']`                         | Folders or globs a `$ref` file must be inside, relative to `root`. Entries add to the project folder |
| `read.deny`       | [Secret files](#secret-files)   | Globs that are refused inside `allow` too. Entries add to the secret list                            |
| `read.extensions` | `.json`, `.yaml`, `.yml`, `.md` | Endings a `$ref` file must have. Entries add to the list                                             |

A glob takes `*`, `**`, `?`, and `{a,b}` groups that are not nested. It has no `[abc]` class and no `!` negation, and it is case-sensitive. A `deny` pattern without a slash matches the file name in any folder.

## `net` {#net}

Which hosts Kubb may request. `false` reaches none, and `true` reaches any host.

| Setting         | Default         | What it does                                                                                     |
| --------------- | --------------- | ------------------------------------------------------------------------------------------------ |
| `net.public`    | `true`          | Allows every host whose addresses are all public. Set `false` to reach only the hosts in `allow` |
| `net.allow`     | `[]`            | Hosts that are always allowed, private ones too: `host`, `*.host`, `host:port`, or an IP address |
| `net.deny`      | `[]`            | Hosts that are always refused. A deny wins over an allow                                         |
| `net.proxy`     | `false`         | Sends requests through HTTP_PROXY or HTTPS_PROXY. See [Proxy](#proxy)                            |
| `net.transport` | `nodeTransport` | The code that opens the connection                                                               |

A host is not public when it resolves to a loopback, private, link-local, or cloud metadata address, such as `localhost`. Kubb follows up to 5 redirects, checks each one against these rules, and refuses a redirect from `https` to `http`.

## Secret files {#secret-files}

Kubb always refuses these files, even with `read: true`:

- `.env` and `.env.*`
- Key and certificate files: `*.crt`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.cer`, `*.der`
- `.npmrc`, `.netrc`, `auth.json`, `token.json`, `kubeconfig*`
- `credentials*.json`, `credentials*.yaml`, `credentials*.yml`, `service-account*.json`
- `secret.*` and `secrets.*`
- `*.tfstate`, `*.tfvars`, and `*.tfvars.json`
- Anything under `.git`, `.ssh`, `.aws`, `.kube`, `.gnupg`, `.docker`, or `.kubb`

## The input {#input}

The config's `input` is always read.

- The folder of a file input is readable.
- Every URL on the host and port of a URL input is allowed.
- The host of a git input is allowed. A git repository on a host the `net` rules refuse is not fetched.

## Different rules per environment {#environments}

The config is TypeScript, so it can read the environment when one place needs another rule:

```ts [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  security: {
    // No network on a CI runner.
    net: process.env.CI ? false : { allow: ['specs.corp.internal'] },
  },
})
```

## Proxy {#proxy}

With `net.proxy: true`, requests go through HTTP_PROXY or HTTPS_PROXY. Kubb then checks the hostname only, because the proxy makes the connection.

A host on NO_PROXY gets a direct connection, with the address check. An entry is `host`, `.host`, `*.host`, `host:port`, or `*`. An address range such as `10.0.0.0/8` is not matched.

## Kubb Studio {#studio-and-mcp}

| Run                              | Files it reads                     | What the `security` option can do |
| -------------------------------- | ---------------------------------- | --------------------------------- |
| A self-hosted Kubb Studio runner | The built-in rules                 | Open and close                    |
| A hosted Kubb Studio runner      | Only the repository of a git input | Only close                        |

- "Only close" means a deny list, `false`, and `net.public: false` apply. An `allow` list and `true` do not.
