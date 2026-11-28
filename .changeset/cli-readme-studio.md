---
'@kubb/cli': patch
---

Fix the `kubb studio` section of the README.

- The token is stored per project, keyed by the folder that holds `kubb.config.ts`, and the pairing key goes to the system keychain.
- The CLI asks for permissions in one checklist. Outside an interactive terminal it asks nothing, so pass the `--allow-*` flags the run needs.
- The section lists every action and the `--allow-read`, `--allow-read-ast`, and `--allow-file-refs` flags. `--allow-file-refs` also lets a `$ref` read a URL on a host that is not public, and the CLI asks for it once per project.
