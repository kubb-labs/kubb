---
layout: doc
title: Security - Which files and hosts Kubb may read
description: Reference for the security option in kubb.config.ts. The set for each kind of run, the read and net values, the files Kubb always refuses, and how a Kubb Studio agent and the MCP server apply them.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Security
  icon: i-iconoir-shield-check
---

# Security

A spec can point at other files and URLs with `$ref`. The [`security`](/docs/5.x/reference/configuration#security) option in `kubb.config.ts` sets which local files and hosts Kubb reads for them. A file or host the rules refuse fails the run with [`KUBB_ACCESS_REFUSED`](/docs/5.x/reference/diagnostics#kubb-access-refused).

```ts [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  security: {
    default: {
      read: { allow: ['../shared-schemas'], deny: ['fixtures/private/**'] },
      net: { allow: ['specs.corp.internal'], deny: ['*.example.org'] },
    },
    ci: { net: { proxy: true } },
  },
})
```

Without `security`, `kubb generate` and `unplugin-kubb` read every file and host. The MCP server and a Kubb Studio agent always apply their built-in set.

What Kubb Studio may do on your machine, such as writing files, is a separate topic. See [Permissions](/docs/5.x/reference/permissions).

## Sets {#sets}

`security` holds one set per kind of run. Kubb picks the kind from where it runs.

| Set | When it applies | Built-in rules |
| --- | --- | --- |
| `default` | Every kind of run, before the kind's own set | Local files inside `root` and the input's folder, public hosts |
| `cli` | `kubb generate` and `kubb validate` on your machine, and `unplugin-kubb` | Any host |
| `ci` | `kubb generate` and `kubb validate` on a CI runner | The `default` rules |
| `mcp` | The Kubb MCP server | The `default` rules |
| `agent` | A Kubb Studio agent you host | The `default` rules |
| `sandbox` | A shared Kubb Studio agent | No local file |
| `managed` | A hosted Kubb Studio agent | Only files in the repository of a git input |

The sets apply in this order: the built-in `default`, the built-in set of the kind, your `default`, then your set of the kind. So your `default: { net: false }` also closes a `cli` run.

## Values {#values}

Each set has `read` for local files and `net` for hosts. A value is `false` for nothing, a list for only those entries, an object, or `true` for anything.

| Setting | Default | What it does |
| --- | --- | --- |
| `read.allow` | `['.']` | Folders or globs a `$ref` file must be inside, relative to `root` |
| `read.deny` | [Secret files](#secret-files) | Globs that are refused inside `allow` too |
| `read.extensions` | `.json`, `.yaml`, `.yml`, `.md` | The endings a `$ref` file must have. Not checked when `read` is `true` |
| `net.public` | `true` | Allows every host whose addresses are all public |
| `net.allow` | `[]` | Hosts that are always allowed, private ones too: `host`, `*.host`, `host:port`, or an IP address |
| `net.deny` | `[]` | Hosts that are always refused |
| `net.proxy` | `false` | Sends requests through HTTP_PROXY or HTTPS_PROXY. See [Proxy](#proxy) |
| `net.transport` | `nodeTransport` | The code that opens the connection |

- Your lists add to the built-in ones, and a deny wins over an allow. No set can remove a built-in deny.
- An object with only `deny`, `proxy`, or `transport` keeps an earlier `true` or `false`. After an earlier `false`, an object opens only what it lists.
- A glob takes `*`, `**`, `?`, and one `{a,b}` group. It has no `[abc]` class and no `!` negation, and it matches upper and lower case as written. A pattern without a slash matches the file name in any folder.

## Secret files {#secret-files}

Kubb refuses these files in every set, and `read: true` does not change that:

- `.env` and `.env.*`
- Key and certificate files: `*.crt`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.cer`, `*.der`
- `.npmrc`, `.netrc`, `auth.json`, `token.json`, `kubeconfig*`
- `credentials*.json`, `credentials*.yaml`, `credentials*.yml`, `service-account*.json`
- `secret.*` and `secrets.*`
- `*.tfstate`, `*.tfvars`, and `*.tfvars.json`
- Anything under `.git`, `.ssh`, `.aws`, `.kube`, `.gnupg`, `.docker`, or `.kubb`

## The input {#input}

The `input` your config names is always read.

- The folder of a file input is readable.
- Every URL on the origin of a URL input is allowed.
- The host of a git input is allowed. A git repository on a host the `net` rules refuse is not fetched.

## Proxy {#proxy}

With `net.proxy: true`, requests go through HTTP_PROXY or HTTPS_PROXY. Kubb then checks the hostname only, because the proxy makes the connection.

- A host on NO_PROXY gets a direct connection, with the address check. An entry is `host`, `.host`, `host:port`, or `*`. An address range such as `10.0.0.0/8` is not matched.
- `net.proxy` needs Node 22.21, Node 24.5, Bun 1.4, or later. On another release, a request through the proxy fails.

## Kubb Studio and the MCP server {#studio-and-mcp}

| Run | What your config's `security` can do |
| --- | --- |
| A Kubb Studio agent you host | Open and close, through the `agent` set |
| A shared or hosted Kubb Studio agent | Only close, unless the config sets `sandbox` or `managed` itself |
| The MCP server | Only close, since the AI client may have written the config |

- "Only close" means deny lists, `false`, and `net.public: false` apply. An `allow` list and `true` do not.
- A Kubb Studio agent trusts only the URL of a URL input, not its host. A `$ref` to another path on that host gets the address check.
