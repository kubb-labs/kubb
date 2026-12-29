---
layout: doc
title: Security - Which files and hosts a Studio runner may read
description: Reference for what a spec may read on a Kubb Studio runner. The folders and hosts a $ref may name, the secret files a runner always refuses, and how to limit Kubb outside Studio.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Security
  icon: i-iconoir-shield-check
---

# Security

A spec can `$ref` other files and URLs. On a [Kubb Studio](https://kubb.studio) runner, someone else may have picked the spec, so the runner limits which files and hosts it reads. The rules are fixed: they apply to every generation and every build, and no option opens or closes them.

Everywhere else, Kubb reads each file and host the spec names. That covers `kubb generate`, `kubb validate`, `unplugin-kubb`, and a script. To limit those, see [Limit what a spec may read](/docs/6.x/how-to/recipes#security).

A refused file or host fails the run with [`KUBB_ACCESS_REFUSED`](/docs/6.x/reference/diagnostics#kubb-access-refused). [Permissions](https://kubb.studio/docs/runners/permissions) covers what else Studio may do.

## What a runner may read {#built-in}

| Part         | Self-hosted runner                                          | Hosted (managed) runner         |
| ------------ | ----------------------------------------------------------- | ------------------------------- |
| Files        | Inside the project, and in the folder of a file `input`     | The repository of a git `input` |
| Secret files | [Always refused](#secret-files)                             | [Always refused](#secret-files) |
| File endings | `.json`, `.yaml`, `.yml`, `.md`                             | `.json`, `.yaml`, `.yml`, `.md` |
| Hosts        | Public hosts, and the host and port of a URL or git `input` | Public hosts                    |

The project is the folder the runner starts in. With several configs in one file, the folder and the host of every `input` count for all of them.

The table covers what a `$ref` names. Kubb always reads the `input` file of the runner's own config, on a hosted runner too.

A link counts as the file it points at, so a link inside the project cannot reach a file outside it.

## Hosts {#net}

A host is public when all its addresses are. A loopback, private, link-local, or cloud metadata address is not, so a runner refuses `localhost`.

- The runner follows up to 5 redirects, checks each, and refuses one from `https` to `http`.
- It refuses a `$ref` URL that holds a user name or password.
- It connects directly and does not use `HTTP_PROXY` or `HTTPS_PROXY`.

## Secret files {#secret-files}

A runner refuses these files in any folder:

- `.env`, `.env.*`, `.npmrc`, `.netrc`, `auth.json`, `token.json`, `kubeconfig*`, `secret.*`, `secrets.*`
- `*.crt`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.cer`, `*.der`
- `credentials*` and `service-account*` files that end in `.json`, and `credentials*` files that end in `.yaml` or `.yml`
- `*.tfstate`, `*.tfvars`, `*.tfvars.json`
- Anything under `.git`, `.ssh`, `.aws`, `.kube`, `.gnupg`, `.docker`, or `.kubb`

## When a runner refuses a `$ref` {#fix-a-refusal}

- Inline the schema, or serve it from a public URL.
- On a self-hosted runner, move the file inside the project, or make the internal host the one `input` names.

The rules cover what the spec reads, not your config, your plugins, or the commands they run. To limit those on a self-hosted runner, [limit its container](https://github.com/kubb-labs/kubb/tree/main/docker/runner#limit-the-container).
