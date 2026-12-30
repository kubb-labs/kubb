---
layout: doc
title: Publish Kubb builds with GitHub Actions
description: Add kubb-labs/action to publish an installable package of your generated code on each pull request and list the changed files in a comment.
outline: [2, 3]
order: 3
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# Publish Kubb builds with GitHub Actions

[kubb-labs/action](https://github.com/kubb-labs/action) runs `kubb studio build` on each pull request, publishes the package to Kubb Studio, and comments the install command and the changed files. It installs the `@kubb/build` that matches your Kubb version.

## Add the workflow

Let Kubb Studio add the workflow, so you store no token:

1. In Kubb Studio, open **Settings › Organization › Integrations › GitHub** and connect the repository's GitHub account.
2. Choose **Add repository**, pick the repository, and choose **Open pull request**.
3. Merge that pull request. It adds `.github/workflows/kubb.yml`, which builds each pull request.
4. Without a `kubb.config.ts`, the first run opens a second pull request, `chore: initialize Kubb`. Merge that one too.

To write the file yourself, pick the repository under **Repository** in the project's **Edit** dialog in Kubb Studio, then add:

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

The `push` trigger builds `main`, so pull requests have a build to compare with. The workflow Kubb Studio adds leaves it out, so add it there too. Each build of `main` is a [release](https://kubb.studio/docs/builds/publish-from-ci#build-versions) and fails when its version already exists. A pull request build is a preview that expires after seven days.

Fork pull requests get no ID token or secrets, so the action skips them.

> [!IMPORTANT]
> To let the action open the `chore: initialize Kubb` pull request, turn on **Allow GitHub Actions to create and approve pull requests** in GitHub under **Settings › Actions › General**.

## Use a CI token instead

When the repository is not in Kubb Studio, store a [CI token](https://kubb.studio/docs/builds/publish-from-ci#prerequisites) as the secret `KUBB_TOKEN`. Pass it to the action and drop `id-token: write`:

```yaml [.github/workflows/kubb.yml]
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

## Next steps

- [Install a build](https://kubb.studio/docs/builds/publish-from-ci#install-the-build) by name from Kubb Studio's npm registry.
- [Download release builds](https://kubb.studio/docs/builds/github-actions#download-release-builds) to publish them to npm or copy them to S3.
- Look up the action's inputs and outputs in the [action reference](https://kubb.studio/docs/builds/github-action-reference).
