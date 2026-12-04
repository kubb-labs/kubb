---
'@kubb/adapter-oas': patch
---

Give `KUBB_INVALID_SPEC` the location of the problem in the spec. `kubb validate` now prints its line and column, such as `at: openapi.yaml:8:9`, and the `json` report has a `position`. A missing `$ref` points at the line that uses it. Each `KUBB_INVALID_SPEC` warning from `kubb generate` with `validate: true` gets its location too.

The message now names each problem by its JSON pointer, such as `/paths/~1pets/get/responses/200 must have required property 'description'`, instead of a code frame from a JSON copy of the spec with the wrong line numbers.
