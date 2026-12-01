---
'@kubb/adapter-oas': patch
---

`adapterOas` checks the spec only with `validate: true`, which makes `kubb generate` about 0.5 s faster on a large spec.

- Generates the same files and exits with the same code. Only the `KUBB_INVALID_SPEC` warnings no longer print by default.
- Run `kubb validate` to check a spec on its own, for example in CI before `kubb generate`.

```diff
- adapter: adapterOas(),
+ adapter: adapterOas({ validate: true }),
```
