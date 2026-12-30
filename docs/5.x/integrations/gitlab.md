---
layout: doc
title: Publish Kubb builds with GitLab CI
description: Add a GitLab CI job that runs kubb studio build on each merge request and posts the install command as a merge request note.
outline: [2, 3]
order: 4
navigation:
  title: GitLab CI
  icon: i-simple-icons-gitlab
---

# Publish Kubb builds with GitLab CI

A GitLab job runs `kubb studio build` on each merge request and protected branch, and needs the [prerequisites](https://kubb.studio/docs/builds/publish-from-ci#prerequisites) and a committed npm lockfile. [CI builds](https://kubb.studio/docs/builds/publish-from-ci#install-the-build) covers review and install.

## Add the job

1. In Kubb Studio, create a token for the project under **Settings › Organization › Integrations › CI**.
2. In GitLab, store it under **Settings › CI/CD › Variables** as `KUBB_TOKEN`, masked and **Protected**.
3. Add the job:

```yaml [.gitlab-ci.yml]
kubb-build:
  stage: build
  image: node:22
  script:
    - npm ci
    - npx kubb studio build
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $KUBB_TOKEN
    - if: $CI_COMMIT_BRANCH && $CI_COMMIT_REF_PROTECTED == "true" && $KUBB_TOKEN
```

The second rule builds protected branches such as `main`, so merge requests have a build to compare with. Unprotected branches and forks get no `KUBB_TOKEN` and skip the job. Each GitLab and Studio project pair needs its own token.

> [!IMPORTANT]
> Merge request pipelines get no protected variables by default. In GitLab 18.1 or later, select **Allow merge request pipelines to access protected variables and runners** under **Settings › CI/CD › Variables**. The pipeline then gets `KUBB_TOKEN` when both branches are protected in one project and its user can merge into the target ([details](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/#control-access-to-protected-variables-and-runners)).

> [!WARNING]
> A merge request build is a [release](https://kubb.studio/docs/builds/publish-from-ci#build-versions) that becomes `latest`, and fails unless its version beats the last release. For a preview, pass a higher prerelease, such as `--package-version 1.2.1-mr.$CI_MERGE_REQUEST_IID.$CI_PIPELINE_IID`.

> [!WARNING]
> Kubb names a branch build after its GitLab slug, so `release/1.0` and `release-1.0` share a build. Keep protected branch slugs distinct.

## Post a merge request note

The job can keep one note per merge request with the install command and changed files.

1. Create a project access token with the `api` scope (which `CI_JOB_TOKEN` lacks), the Reporter role, and an expiry date.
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
