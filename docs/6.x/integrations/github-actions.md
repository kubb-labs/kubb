---
layout: doc
title: Run Kubb in GitHub Actions
description: Run Kubb on each pull request with GitHub Actions. Publish an installable package with Kubb Studio, or check the generated code without it.
outline: [2, 3]
order: 3
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# Run Kubb in GitHub Actions

GitHub Actions runs your `kubb.config.ts` on each pull request, with or without Kubb Studio:

|        | With Kubb Studio                                                                     | Without Kubb Studio                                 |
| ------ | ------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Runs   | `kubb studio build`, through [kubb-labs/action](https://github.com/kubb-labs/action) | `kubb generate`                                     |
| Result | An installable package, and a comment with the changed files                         | A failed job when the committed code is out of date |
| Needs  | A Kubb Studio project                                                                | Kubb in `package.json`, no token                    |

## With Kubb Studio

On each pull request, [kubb-labs/action](https://github.com/kubb-labs/action):

- Installs the `@kubb/build` that matches your Kubb version, and runs `kubb studio build`.
- Publishes the package to Kubb Studio.
- Comments the install command and the changed files.

### Add the workflow

Kubb Studio can add the workflow for you. Both ways store no token.

::tabs

:::tabs-item{label="Let Kubb Studio add it"}

1. In Kubb Studio, open **Settings › Organization › Integrations › GitHub** and connect the repository's GitHub account.
2. Choose **Add repository**, pick the repository, and choose **Open pull request**.
3. Merge that pull request. It adds `.github/workflows/kubb.yml`, which builds each pull request.
4. In that file, add a `push` trigger under `on`, which Kubb Studio leaves out:

```yaml [.github/workflows/kubb.yml]
push:
  branches: [main]
```

:::

:::tabs-item{label="Write it yourself"}

1. In Kubb Studio, open the project's **Edit** dialog and pick the repository under **Repository**.
2. Add the workflow:

```yaml [.github/workflows/kubb.yml]
on:
  pull_request:
    # `closed` deletes the pull request's Studio runner. GitHub leaves it out by default.
    types: [opened, synchronize, reopened, closed]
  push:
    branches: [main]

permissions:
  contents: write
  pull-requests: write
  id-token: write

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: kubb-labs/action@v0
```

:::

::

| Event                    | What the action does                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Pull request             | Publishes a preview that expires after seven days                                                                       |
| Pull request from a fork | Nothing. Forks get no ID token or secrets                                                                               |
| Push to `main`           | Publishes a [release](https://kubb.studio/docs/builds/publish-from-ci#build-versions), which pull requests compare with |

A release build fails when its version already exists or is not higher than the last release.

### Start without a config

Without a `kubb.config.ts`, the first run opens a second pull request, `chore: initialize Kubb`. Merge that one too.

> [!IMPORTANT]
> To let the action open that pull request, turn on **Allow GitHub Actions to create and approve pull requests** in GitHub under **Settings › Actions › General**.

`actions/checkout` stores the workflow's token in the Git configuration, where install scripts can read it. Only that pull request needs the token there, so once `kubb.config.ts` is on `main`:

- Set `contents: read`.
- Add `persist-credentials: false` under `with` of `actions/checkout`.

### Use a CI token instead

When the repository is not in Kubb Studio:

1. Store a [CI token](https://kubb.studio/docs/builds/publish-from-ci#prerequisites) as the secret `KUBB_TOKEN`.
2. Drop `id-token: write` from the workflow.
3. Pass the token to the action:

```yaml [.github/workflows/kubb.yml]
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

### Next steps

- [Install a build](https://kubb.studio/docs/builds/publish-from-ci#install-the-build) by name from Kubb Studio's npm registry.
- [Download release builds](https://kubb.studio/docs/builds/github-actions#download-release-builds) to publish them to npm or copy them to S3.
- [Look up the action's inputs and outputs](https://kubb.studio/docs/builds/github-action-reference).

## Without Kubb Studio

This workflow generates the code again and compares it with the files you committed:

```yaml [.github/workflows/kubb-check.yml]
on:
  pull_request:

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - run: npm ci
      - run: npx kubb generate
      - run: git add src/gen && git diff --cached --exit-code --stat
```

The last step fails when the committed files differ from the new output, and lists them.

- Replace `src/gen` with your `output.path`.
- When the job fails, run `npx kubb generate` and commit the result.
- If you do not commit the generated files, replace that step with your own build, such as `npm run build`.

[Check generated code in CI](/docs/6.x/how-to/recipes#check-generated-code-in-ci) covers `shared.path`, formatters, and linters.
