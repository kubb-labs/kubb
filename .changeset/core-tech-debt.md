---
'@kubb/core': patch
---

Fix several problems in core.

- A diagnostic with a code this copy of core does not know now renders instead of throwing a `TypeError`.
- A git `input` never runs the `ext::` transport. With `security` set, the repository must be an http or https URL.
- `generate()` now fires `kubb:generation:end` and `kubb:generation:summary` before it rethrows an unexpected error.
- An `override` entry that is not an object fails with `KUBB_INVALID_PLUGIN_OPTIONS` instead of a `TypeError`.
- `Kubb.isUpToDate` takes a `configFile`, and returns `false` when that file imports a module by a relative path.
- Without `security`, a `$ref` to a secret file such as `.env` still reads but reports a `KUBB_ACCESS_REFUSED` warning. A later minor version refuses it.
- An `override` entry can no longer set `variants` in its type.
- A `variants` entry with an array of variants, a `type: 'variant'` filter, or a variant named `default` fails with `KUBB_INVALID_PLUGIN_OPTIONS`.
- `safeBuild()` returns a setup failure, such as a duplicate plugin or a dependency cycle, as a diagnostic instead of rejecting.
- The temp folder Kubb falls back to when `~/.kubb` is not writable is now per user, `kubb-<uid>`.
