---
layout: doc
title: Publish Kubb builds with GitLab CI
description: Add a GitLab CI job that runs kubb studio build on each merge request, posts the install command as a note, and lets other projects install the build by name.
outline: [2, 3]
order: 4
navigation:
  title: GitLab CI
  icon: i-simple-icons-gitlab
---

# Publish Kubb builds with GitLab CI

A GitLab job runs `kubb studio build` on each merge request and on each protected branch. Kubb Studio stores the result as an npm package that your other projects install by name.

## Before you start

You need the [prerequisites](/docs/5.x/integrations/ci#prerequisites):

- Kubb 5.6.2 or later.
- `@kubb/build` as a devDependency, at the same version as `kubb`.
- A committed npm lockfile, so `npm ci` is the only setup.

## Build on merge requests

### Create the CI token

1. In Kubb Studio, open **Settings › Integrations › CI**.
2. Create a token and pick the project it builds.
3. In GitLab, open **Settings › CI/CD › Variables** and store the token as `KUBB_TOKEN`.
4. Mark the variable as **Masked** and **Protected**, so only pipelines for protected branches get it.

The token links the pipeline to that Studio project, so the job passes no project or package name.

> [!NOTE]
> Each pair of GitLab project and Studio project needs its own token.

### Add the job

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

| Rule   | Runs the job on                                 | Why                                                           |
| ------ | ----------------------------------------------- | ------------------------------------------------------------- |
| First  | Each merge request pipeline                     | Publishes a preview build of the merge request.               |
| Second | Each push to a protected branch, such as `main` | Gives each merge request a target branch build to compare to. |

Both rules need `KUBB_TOKEN`. A pipeline without it, such as one for an unprotected branch or a fork, skips the job before `npm ci`.

The job log ends with the install commands of the build:

```text
  Use     npm i https://kubb.studio/packages/@acme/api/-/api-1.2.0.tgz
  Latest  npm i https://kubb.studio/packages/@acme/api.tgz
```

> [!WARNING]
> Kubb names a branch build after GitLab's branch slug, so `release/1.0` and `release-1.0` share one build. Give protected branches names that stay distinct as slugs.

### Let merge request pipelines read the token

By default, GitLab does not pass protected variables to merge request pipelines, so the first rule never matches.

In GitLab 18.1 or later:

1. Open **Settings › CI/CD › Variables**.
2. Select **Allow merge request pipelines to access protected variables and runners**.

The pipeline then gets `KUBB_TOKEN` only when all of these are true:

- The source branch and the target branch are both protected.
- Both branches are in the same project.
- The user who starts the pipeline can merge into the target branch.

See [merge request pipelines](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/#control-access-to-protected-variables-and-runners) in the GitLab docs.

## Post the result as a merge request note

The job can write one note per merge request with the install command and the changed files. It updates that note on each new pipeline.

### Create the GitLab token

1. In GitLab, create a project access token with the `api` scope. `CI_JOB_TOKEN` lacks that scope.
2. Give it the lowest role that can comment on merge requests, such as Reporter, and an expiry date.
3. Store it as the CI/CD variable `GITLAB_API_TOKEN`.
4. Mark the variable as **Masked** and **Protected**, like `KUBB_TOKEN`.

> [!IMPORTANT]
> Masking only hides the value in job logs. Any code the job runs can still read the token, including `npm ci` install scripts.

### Save the build result

Write the `--json` output to a file, then run the note script:

```yaml [.gitlab-ci.yml]
script:
  - npm ci
  - npx kubb studio build --json > build.json
  - '[ -z "$CI_MERGE_REQUEST_IID" ] || [ -z "$GITLAB_API_TOKEN" ] || node scripts/kubb-note.mjs'
```

The last line skips the note outside a merge request, and when `GITLAB_API_TOKEN` is missing.

### Add the note script

The script needs only Node. For a scoped package such as `@acme/api`, the note shows the install by name. For a package without a scope, it shows the tarball URL.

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

// One note per merge request: update the note that starts with the marker, or create it.
const existing = (await (await fetch(`${notes}?per_page=100`, { headers })).json()).find((note) => note.body.startsWith(marker))

const response = await fetch(existing ? `${notes}/${existing.id}` : notes, {
  method: existing ? 'PUT' : 'POST',
  headers,
  body: JSON.stringify({ body: lines.join('\n\n') }),
})

if (!response.ok) throw new Error(`GitLab answered ${response.status}`)
```

::

The note looks like this:

```text
Kubb build: npm i @acme/api@1.2.1-pr.12.3

Open in Kubb Studio

Changes against main: 2 added · 5 modified · 0 deleted
```

## Install the build in another project

Studio serves builds as an npm registry, so a frontend project installs a build by name.

1. In Kubb Studio, create a registry key under **Settings › Integrations**.
2. In the GitLab project that installs the build, store it as the masked CI/CD variable `KUBB_REGISTRY_TOKEN`.
3. Commit this `.npmrc`. Replace `@acme` with the scope of your package:

   ```ini [.npmrc]
   @acme:registry=https://kubb.studio/packages/
   //kubb.studio/:_authToken=${KUBB_REGISTRY_TOKEN}
   ```

4. Install the build:

   ```shell [Terminal]
   npm i @acme/api           # the latest release
   npm i @acme/api@preview   # the newest merge request preview
   ```

`npm ci` in that project's pipeline reads the key from the environment, so the job needs no extra step.

> [!NOTE]
> A preview expires after seven days. Install it to test a merge request, not to ship.

See [Install the build](/docs/5.x/integrations/ci#install-the-build) for a package without a scope, and [Review the build](/docs/5.x/integrations/ci#review-the-build) to read a build in Studio.
