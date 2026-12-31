---
layout: doc
title: Run Kubb in GitLab CI
description: Run Kubb on each merge request with GitLab CI. Publish an installable package with Kubb Studio, or check the generated code without it.
outline: [2, 3]
order: 4
navigation:
  title: GitLab CI
  icon: i-simple-icons-gitlab
---

# Run Kubb in GitLab CI

GitLab CI runs your `kubb.config.ts` on each merge request, with or without Kubb Studio:

|        | With Kubb Studio                                                    | Without Kubb Studio                                 |
| ------ | ------------------------------------------------------------------- | --------------------------------------------------- |
| Runs   | `kubb studio build`                                                 | `kubb generate`                                     |
| Result | An installable package, and an optional note with the changed files | A failed job when the committed code is out of date |
| Needs  | A Kubb Studio project                                               | Kubb in `package.json`, no token                    |

## With Kubb Studio

A GitLab job runs `kubb studio build` on each merge request and protected branch. It needs:

- The [prerequisites](https://kubb.studio/docs/builds/publish-from-ci#prerequisites) of a CI build.
- `@kubb/studio` and `@kubb/build` in `devDependencies`, at the same version as `kubb`.
- A committed npm lockfile.

[CI builds](https://kubb.studio/docs/builds/publish-from-ci#install-the-build) covers review and install.

### Add the job

1. In Kubb Studio, create a token for the project under **Settings › Organization › Integrations › CI**.
2. In GitLab, store it under **Settings › CI/CD › Variables** as `KUBB_TOKEN`, masked and **Protected**.
3. Add the job:

```yaml [.gitlab-ci.yml]
kubb-build:
  stage: build
  image: node:24
  script:
    - npm ci
    - npx kubb studio build
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $KUBB_TOKEN
    - if: $CI_COMMIT_BRANCH && $CI_COMMIT_REF_PROTECTED == "true" && $KUBB_TOKEN
```

- The second rule builds protected branches such as `main`, so merge requests have a build to compare with.
- Unprotected branches and forks get no `KUBB_TOKEN` and skip the job.
- Each GitLab and Studio project pair needs its own token.

> [!WARNING]
> Kubb names a branch build after its GitLab slug, so `release/1.0` and `release-1.0` share a build. Keep protected branch slugs distinct.

### Give merge requests the token

Merge request pipelines get no protected variables by default. In GitLab 18.1 or later, select **Allow merge request pipelines to access protected variables and runners** under **Settings › CI/CD › Variables**.

> [!IMPORTANT]
> The pipeline then gets `KUBB_TOKEN` under [two conditions](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/#control-access-to-protected-variables-and-runners):
>
> - Both branches are protected, in one project.
> - The user who runs it can merge into the target branch.

### Choose the version

> [!WARNING]
> A merge request build is a [release](https://kubb.studio/docs/builds/publish-from-ci#build-versions) that becomes `latest`, and fails unless its version beats the last release.

For a preview, pass a higher prerelease, such as `--package-version 1.2.1-mr.$CI_MERGE_REQUEST_IID.$CI_PIPELINE_IID`.

### Post a merge request note

The job can keep one note per merge request with the install command and changed files.

1. Create a project access token with the `api` scope, the Reporter role, and an expiry date. `CI_JOB_TOKEN` lacks that scope.
2. Store it as `GITLAB_API_TOKEN`, masked and **Protected**.
3. Save the build result and run the script:

```yaml [.gitlab-ci.yml]
script:
  - npm ci
  - npx kubb studio build --json > build.json
  - '[ -z "$CI_MERGE_REQUEST_IID" ] || [ -z "$GITLAB_API_TOKEN" ] || node scripts/kubb-note.mjs'
```

> [!WARNING]
> Masking only hides a value in job logs. Any code the job runs can read the token, `npm ci` install scripts included.

::code-collapse{name="scripts/kubb-note.mjs, Node only"}

```js [scripts/kubb-note.mjs]
import { readFileSync } from 'node:fs'

const build = JSON.parse(readFileSync('build.json', 'utf8'))
const marker = '<!-- kubb-build -->'

const byName = build.name?.startsWith('@') && build.version
const install = byName ? `${build.name}@${build.version}` : (build.versionUrl ?? build.url)

const lines = [marker, `Kubb build: \`npm i ${install}\``]
if (build.runnerUrl) lines.push(`[Open in Kubb Studio](${build.runnerUrl})`)

const counts = (c) => `${c.added.length} added · ${c.modified.length} modified · ${c.deleted.length} deleted`
const { branchChanges: branch, changes } = build

if (branch?.base) lines.push(`Changes against \`${branch.branch}\`: ${counts(branch)}`)
else if (branch?.baseFound) lines.push(`No build of \`${branch.branch}\` for this package yet`)
else if (branch) lines.push(`No build of \`${branch.branch}\` to compare with`)

if (changes?.base) {
  lines.push(`Changes since ${changes.base.commit?.slice(0, 7) ?? changes.base.createdAt}: ${counts(changes)}`)
}

const { CI_API_V4_URL, CI_PROJECT_ID, CI_MERGE_REQUEST_IID, GITLAB_API_TOKEN } = process.env
const notes = `${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/merge_requests/${CI_MERGE_REQUEST_IID}/notes`
const headers = { 'PRIVATE-TOKEN': GITLAB_API_TOKEN, 'Content-Type': 'application/json' }

// Update the marked note, or create it.
const existing = (await (await fetch(`${notes}?per_page=100`, { headers })).json()).find((note) => note.body.startsWith(marker))

const response = await fetch(existing ? `${notes}/${existing.id}` : notes, {
  method: existing ? 'PUT' : 'POST',
  headers,
  body: JSON.stringify({ body: lines.join('\n\n') }),
})

if (!response.ok) throw new Error(`GitLab answered ${response.status}`)
```

::

## Without Kubb Studio

This job generates the code again and compares it with the files you committed:

```yaml [.gitlab-ci.yml]
kubb-check:
  image: node:24
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - npm ci
    - npx kubb generate
    - git add src/gen && git diff --cached --exit-code --stat
```

The last command fails when the committed files differ from the new output, and lists them.

- Replace `src/gen` with your `output.path`.
- When the job fails, run `npx kubb generate` and commit the result.
- If you do not commit the generated files, replace that command with your own build, such as `npm run build`.

[Check generated code in CI](/docs/6.x/how-to/recipes#check-generated-code-in-ci) covers `shared.path`, formatters, and linters.
