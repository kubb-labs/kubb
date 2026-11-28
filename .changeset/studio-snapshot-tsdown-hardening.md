---
'@kubb/cli': patch
'@kubb/studio': patch
---

Keep the project's `tsconfig.json` and build target when `kubb studio snapshot` builds `dist`, and show when it fetches tsdown.

- Run the `npx` tsdown without install scripts and without `KUBB_TOKEN` in its environment.
- Print `kubb:info` notices, such as the tsdown fetch, as steps in the CI log.
- Report a failed `npx` build as a build error, not a missing dependency.
