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

A GitLab job runs `kubb studio build` on each merge request and on each protected branch. It needs the [prerequisites](/docs/5.x/integrations/ci#prerequisites): Kubb 5.38.0 or later, `@kubb/build`, and a committed npm lockfile.

## Add the job

1. In Kubb Studio, create a token under **Settings › Integrations › CI** and pick the project it builds.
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

The first rule builds each merge request. The second builds each protected branch, such as `main`, so a merge request has a target branch build to compare with.

Both rules need `KUBB_TOKEN`, so a pipeline for an unprotected branch or a fork skips the job. The token links the pipeline to one Studio project, and each pair of GitLab project and Studio project needs its own.

> [!IMPORTANT]
> GitLab does not pass protected variables to merge request pipelines by default. In GitLab 18.1 or later, select **Allow merge request pipelines to access protected variables and runners** under **Settings › CI/CD › Variables**.
>
> The pipeline then gets `KUBB_TOKEN` when both branches are protected and in the same project, and the user who starts it can merge into the target branch. See [merge request pipelines](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/#control-access-to-protected-variables-and-runners).

> [!WARNING]
> Kubb reads pull request numbers on GitHub Actions only, so a merge request build is a release, not a preview. It takes the `version` in `package.json`, or a patch bump of the last release, and becomes `latest`. When that `version` is not higher than the last release, the build fails. To publish a preview, pass a prerelease version that is higher than the last release, such as `--package-version 1.2.1-mr.$CI_MERGE_REQUEST_IID.$CI_PIPELINE_IID`.

> [!WARNING]
> Kubb names a branch build after GitLab's branch slug, so `release/1.0` and `release-1.0` share one build. Give protected branches names that stay distinct as slugs.

## Post a merge request note

The job can keep one note per merge request with the install command and the changed files.

1. Create a project access token with the `api` scope, the Reporter role, and an expiry date. `CI_JOB_TOKEN` lacks that scope.
2. Store it as `GITLAB_API_TOKEN`, masked and **Protected**.
3. Save the build result and run the note script:

```yaml [.gitlab-ci.yml]
script:
  - npm ci
  - npx kubb studio build --json > build.json
  - '[ -z "$CI_MERGE_REQUEST_IID" ] || [ -z "$GITLAB_API_TOKEN" ] || node scripts/kubb-note.mjs'
```

The last line skips the note outside a merge request and when the token is missing.

> [!WARNING]
> Masking only hides a value in job logs. Any code the job runs can read the token, including `npm ci` install scripts.

The script needs only Node. It shows `npm i @acme/api@1.2.1` for a scoped package and the tarball URL for any other.

::code-collapse{name="scripts/kubb-note.mjs"}

```js [scripts/kubb-note.mjs]
import { readFileSync } from 'node:fs'

const build = JSON.parse(readFileSync('build.json', 'utf8'))
const marker = '<!-- kubb-build -->'

// A scoped package installs by name through the registry line in `.npmrc`. Any other package installs by URL.
const byName = build.name?.startsWith('@') && build.version
const install = byName ? `${build.name}@${build.version}` : (build.versionUrl ?? build.url)

const lines = [marker, `Kubb build: \`npm i ${install}\``]
if (build.runnerUrl) lines.push(`[Open in Kubb Studio](${build.runnerUrl})`)

const counts = (c) => `${c.added.length} added · ${c.modified.length} modified · ${c.deleted.length} deleted`
const { branchChanges: branch, changes } = build

if (branch) {
  if (branch.base) lines.push(`Changes against \`${branch.branch}\`: ${counts(branch)}`)
  else if (branch.baseFound) lines.push(`No build of \`${branch.branch}\` for this package yet`)
  else lines.push(`No build of \`${branch.branch}\` to compare with`)
}

if (changes?.base) {
  lines.push(`Changes since ${changes.base.commit?.slice(0, 7) ?? changes.base.createdAt}: ${counts(changes)}`)
}

const { CI_API_V4_URL, CI_PROJECT_ID, CI_MERGE_REQUEST_IID, GITLAB_API_TOKEN } = process.env
const notes = `${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/merge_requests/${CI_MERGE_REQUEST_IID}/notes`
const headers = { 'PRIVATE-TOKEN': GITLAB_API_TOKEN, 'Content-Type': 'application/json' }

// Updates the note that starts with the marker, or creates it, so a merge request keeps one note.
const existing = (await (await fetch(`${notes}?per_page=100`, { headers })).json()).find((note) => note.body.startsWith(marker))

const response = await fetch(existing ? `${notes}/${existing.id}` : notes, {
  method: existing ? 'PUT' : 'POST',
  headers,
  body: JSON.stringify({ body: lines.join('\n\n') }),
})

if (!response.ok) throw new Error(`GitLab answered ${response.status}`)
```

::

## Install the build

Studio serves builds as an npm registry, so another project installs a build by name:

```shell [Terminal]
npm i @acme/api           # the latest release
npm i @acme/api@1.2.1     # one version
```

That project needs a registry key and two `.npmrc` lines. See [Install the build](/docs/5.x/integrations/ci#install-the-build) for the setup, and [Review the build](/docs/5.x/integrations/ci#review-the-build) to read a build in Studio.
