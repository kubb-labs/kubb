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

The rules apply wherever Kubb runs, including CI. Without `security`, `kubb generate`, `kubb validate`, and `unplugin-kubb` read every file and host. See [Limit what a spec may read](/docs/5.x/how-to/recipes#security) for configs, and [Permissions](https://kubb.studio/docs/runners/permissions) for what Studio may do.

## The built-in rules {#built-in}

Once `security` is set, Kubb adds the configured rules to these:

| Part         | Built-in rule                                      |
| ------------ | -------------------------------------------------- |
| Files        | Inside `root`, and in the folder of a file `input` |
| Secret files | [Always refused](#secret-files)                    |
| File endings | `.json`, `.yaml`, `.yml`, `.md`                    |
| Hosts        | Public hosts only                                  |

## `read` {#read}

`false` reads no local files, and `true` reads any folder and skips the ending check.

| Setting           | Default                         | What it does                                                      |
| ----------------- | ------------------------------- | ----------------------------------------------------------------- |
| `read.allow`      | `['.']`                         | Folders or globs a `$ref` file must be inside, relative to `root` |
| `read.deny`       | [Secret files](#secret-files)   | Globs refused even inside `allow`                                 |
| `read.extensions` | `.json`, `.yaml`, `.yml`, `.md` | Endings a `$ref` file must have                                   |

Entries add to the default. Globs take `*`, `**`, `?`, and unnested `{a,b}`, but no `[abc]` or `!` negation, and are case-sensitive. A `deny` pattern without a slash matches the file name in any folder.

## `net` {#net}

`false` reaches no host, and `true` reaches any.

| Setting         | Default         | What it does                                                                    |
| --------------- | --------------- | ------------------------------------------------------------------------------- |
| `net.public`    | `true`          | Allows every host whose addresses are all public. `false` allows only `allow`   |
| `net.allow`     | `[]`            | Hosts always allowed, private ones too: `host`, `*.host`, `host:port`, or an IP |
| `net.deny`      | `[]`            | Hosts always refused, even when allowed                                         |
| `net.proxy`     | `false`         | Sends requests through HTTP_PROXY or HTTPS_PROXY. See [Proxy](#proxy)           |
| `net.transport` | `nodeTransport` | The code that opens the connection                                              |

A host with a loopback, private, link-local, or cloud metadata address, such as `localhost`, is not public. Kubb follows up to 5 redirects, checks each, and refuses `https` to `http`.

## Secret files {#secret-files}

Kubb always refuses these files, even with `read: true`:

- `.env`, `.env.*`, `.npmrc`, `.netrc`, `auth.json`, `token.json`, `kubeconfig*`, `secret.*`, `secrets.*`
- `*.{crt,pem,key,p12,pfx,cer,der}`
- `credentials*.{json,yaml,yml}`, `service-account*.json`
- `*.tfstate`, `*.tfvars`, `*.tfvars.json`
- Anything under `.git`, `.ssh`, `.aws`, `.kube`, `.gnupg`, `.docker`, or `.kubb`

## The input {#input}

Kubb always reads `input`, the folder of a file input, and every URL on a URL input's host and port. A git input's host is allowed unless `net` refuses it.

## Proxy {#proxy}

With `net.proxy: true`, requests use HTTP_PROXY or HTTPS_PROXY, and Kubb checks only the hostname. NO_PROXY hosts connect directly, with the address check. An entry is `host`, `.host`, `*.host`, `host:port`, or `*`, not a range such as `10.0.0.0/8`.

## Kubb Studio {#studio-and-mcp}

A self-hosted runner applies the built-in rules, which `security` can open or close. A hosted runner reads only a git input's repository, and `security` can only close it: a deny list, `false`, and `net.public: false` apply, but `allow` and `true` do not.
