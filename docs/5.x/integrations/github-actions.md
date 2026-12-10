---
layout: doc
title: Publish Kubb builds with GitHub Actions
description: Add kubb-labs/action to publish a Kubb Studio build on each pull request, then download each release build to publish it to npm or copy it to S3.
outline: [2, 3]
order: 3
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# Publish Kubb builds with GitHub Actions

The [kubb-labs/action](https://github.com/kubb-labs/action) publishes a Studio build on each pull request and comments the changed files. After each release, Studio can start the same workflow, and the action downloads the release build for your next steps.

It needs Kubb 5.38.0 or later, and no `KUBB_TOKEN` secret once you add the repository in Kubb Studio. The action installs the matching `@kubb/build` when the repository has none, and Kubb 5.40.0 or later uses it. On an older release, add `@kubb/build` as a devDependency.

## Build on pull requests

### Add the repository in Studio

Let Studio open the pull request that adds the workflow:

1. In Kubb Studio, open **Settings › Integrations › GitHub** and connect the GitHub account that owns the repository.
2. Choose **Add repository**, pick the repository, and choose **Open pull request**.
3. Merge the pull request. It adds `.github/workflows/kubb.yml`.
4. When the repository has no `kubb.config.ts`, the first run opens a second pull request, `chore: initialize Kubb`. Merge it too.

Each run swaps a GitHub ID token at Studio for a one-hour key that publishes for that repository only. You store no token.

### Add the workflow by hand

Add the repository in Studio first and tie a project to it under **Projects › Edit**. Then add this workflow:

```yaml [.github/workflows/kubb.yml]
name: Kubb build

on:
  pull_request:
    # `closed` deletes the pull request's Studio runner. GitHub leaves it out by default.
    types: [opened, synchronize, reopened, closed]
  # Pull requests compare with a build of their base branch, so list every branch they target.
  push:
    branches: [main, 'release/**']

permissions:
  contents: write
  pull-requests: write
  # Proves the repository to Kubb Studio, in place of a KUBB_TOKEN secret.
  id-token: write

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: kubb-labs/action@v0
```

| Permission             | Lets the action                                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull-requests: write` | Post and update the build comment.                                                                                                                                                            |
| `id-token: write`      | Swap a GitHub ID token for a one-hour Studio key. Leave it out when you pass `token`.                                                                                                         |
| `contents: write`      | Open an initialization pull request when the repository has no Kubb config. Also turn on **Allow GitHub Actions to create and approve pull requests** under **Settings › Actions › General**. |

> [!NOTE]
> GitHub gives fork pull requests no secrets and no ID token, so the action skips their build and logs why.

### Trusted workflow

Studio trusts one workflow file per repository, `.github/workflows/kubb.yml` by default, and refuses runs from any other file. To rename the file, choose **Change workflow** on the repository's row in the **Repositories** tab of the GitHub page.

### Use a CI key instead

Use a stored key when the repository is not added in Studio, or when Studio cannot reach GitHub. Create a CI key as the [prerequisites](/docs/5.x/integrations/ci#prerequisites) describe, store it as the Actions secret `KUBB_TOKEN`, and drop `id-token: write`:

```yaml
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

### Remove the token

To switch a repository from `KUBB_TOKEN` to the ID token:

1. Add the repository in Studio and tie a project to it under **Projects › Edit**. Its row shows **Uses KUBB_TOKEN**.
2. Add `id-token: write` under `permissions` and remove the `token` input.
3. Merge the change. After the next build the row shows **Connected**.
4. Choose **Pin workflow** on the row and enter the workflow file path.
5. Delete the `KUBB_TOKEN` secret and revoke the key under **Settings › Integrations › CI**.

### Dependencies

`kubb.config.ts` imports its plugins, so the action installs dependencies from the lockfile when `package.json` lists Kubb and `node_modules` is missing. It skips the install when an earlier step installed them, or when you set `install: false`. The [reference](/docs/5.x/reference/github-actions#dependency-install) lists the command per lockfile.

> [!WARNING]
> Install scripts run as the same user as the action. They don't get the action's inputs or runtime tokens, but they get the job's `env:`, so keep secrets out of it. With `id-token: write`, every `run` step can also ask for an ID token. If you don't trust your install scripts, let the action install, or install in a job without `id-token: write`.

To cache the install, add the steps before the action. For pnpm, Yarn, or Bun, use that manager's setup step and install command:

```yaml
- uses: actions/checkout@v5
- uses: actions/setup-node@v5
  with:
    node-version: 24
    cache: npm
- run: npm ci
- uses: kubb-labs/action@v0
```

#### Supply-chain protection

The action runs `npm`, `npx`, `pnpm`, `yarn`, and `bun` from `PATH`, so a scanner that shims them, such as [Aikido Safe Chain](https://github.com/AikidoSec/safe-chain), checks what they install. It does not check the pnpm or Yarn release corepack downloads, so install those with a setup step.

Safe Chain shims each manager separately. Verify npm, npx, and the manager of your lockfile:

```yaml
- uses: actions/checkout@v5
- uses: pnpm/action-setup@v4
- name: Install Safe Chain
  run: |
    curl -fsSL https://github.com/AikidoSec/safe-chain/releases/download/1.5.20/install-safe-chain.sh -o /tmp/install-safe-chain.sh
    echo "0ad25efe15d1fa56105157a454d647223e78eb0c53d1f85e3d10afcd722e7bfd  /tmp/install-safe-chain.sh" | sha256sum -c -
    sh /tmp/install-safe-chain.sh --ci
- name: Verify Safe Chain
  # Each line fails unless that manager's shim reports success.
  run: |
    npm safe-chain-verify | grep -F 'OK: Safe-chain works!'
    # Check that npx is the shim before running it, or npx would fetch a registry package.
    test "$(command -v npx)" = "$(dirname "$(command -v npm)")/npx"
    npx safe-chain-verify | grep -F 'OK: Safe-chain works!'
    pnpm safe-chain-verify | grep -F 'OK: Safe-chain works!'
- uses: kubb-labs/action@v0
```

## Where builds go

A build goes to one of two places:

- **Kubb Studio**, the default. Studio stores the package, and you [install it from Studio](/docs/5.x/integrations/ci#install-the-build). Studio can also send each release to your workflow, so you [publish it yourself](#download-release-builds).
- **Your own registry or bucket**, with the `publish` and `published-url` inputs. Your command pushes the package to npm, S3, or Google Cloud Storage with your own credentials, and Studio records only [where it went](#publish-to-your-own-registry).

## Publish to your own registry

Set `publish` to the command that pushes the build, and `published-url` to where it lands. Studio reserves the version and never receives the package or your credentials. This needs Kubb 5.41.0 or later.

::code-group

```yaml [npm]
# Needs an npm token with publish rights in the NPM_TOKEN secret.
- uses: actions/setup-node@v5
  with:
    node-version: 24
    registry-url: https://registry.npmjs.org
- uses: kubb-labs/action@v0
  with:
    publish: npm publish "$KUBB_TARBALL" --provenance --access public
    published-url: https://www.npmjs.com/package/{name}/v/{version}
  env:
    NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

```yaml [S3]
# AWS_ROLE_ARN is an IAM role that trusts GitHub's OIDC provider and may write to the bucket.
- uses: aws-actions/configure-aws-credentials@v5
  with:
    role-to-assume: ${{ vars.AWS_ROLE_ARN }}
    aws-region: eu-west-1
- uses: kubb-labs/action@v0
  with:
    publish: aws s3 cp "$KUBB_TARBALL" "s3://acme-packages/$KUBB_PACKAGE_VERSION.tgz"
    published-url: s3://acme-packages/{version}.tgz
```

::

The command gets [the `KUBB_` variables](/docs/5.x/integrations/ci#publish-to-your-own-registry) in its environment. Read values from them, not from <code v-pre>${{ }}</code> expressions, so nothing is pasted into the command. The action sets the `published-url` output, and the pull request comment links to that URL.

## Download release builds

After each release, Studio can start the trusted workflow with the inputs `build-id`, `version`, and `package-name`. The action then downloads that build instead of making one, and sets the `tarball` output to the `.tgz` path. Your next steps decide where the build goes.

1. Add the `workflow_dispatch` trigger. GitHub refuses a run with inputs the workflow does not declare, and optional inputs keep a manual run working:

   ```yaml [.github/workflows/kubb.yml]
   on:
     workflow_dispatch:
       inputs:
         build-id:
           required: false
         version:
           required: false
         package-name:
           required: false
   ```

2. Give the action an `id`, such as `id: kubb`, and add a template below after it.
3. Merge the workflow to the default branch.
4. In Studio, open the project, choose **Edit**, and turn on **Send releases to GitHub**. An owner of the GitHub account must accept the App's **actions: write** permission.

The build page links the workflow file. GitHub shows how the run ends.

::code-group

```yaml [npm]
# Needs an npm token with publish rights in the NPM_TOKEN secret.
- if: inputs.build-id != ''
  uses: actions/setup-node@v5
  with:
    node-version: 24
    registry-url: https://registry.npmjs.org
- if: inputs.build-id != ''
  run: npm publish "$TARBALL" --provenance --access public
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
    NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

```yaml [S3]
# AWS_ROLE_ARN is an IAM role that trusts GitHub's OIDC provider and may write to the bucket.
- if: inputs.build-id != ''
  uses: aws-actions/configure-aws-credentials@v5
  with:
    role-to-assume: ${{ vars.AWS_ROLE_ARN }}
    aws-region: eu-west-1
- if: inputs.build-id != ''
  run: aws s3 cp "$TARBALL" "s3://acme-packages/$(basename "$TARBALL")"
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
```

```yaml [Pull request]
# Unpacks the build into generated/ and opens a pull request.
- if: inputs.build-id != ''
  run: |
    rm -rf generated
    mkdir generated
    tar -xzf "$TARBALL" -C generated --strip-components=1
    git switch -c "kubb/$VERSION"
    git add generated
    git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
      commit -m "chore: update $PACKAGE to $VERSION"
    git push origin "kubb/$VERSION"
    gh pr create --title "chore: update $PACKAGE to $VERSION" --body "Kubb Studio build $BUILD_ID."
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
    GH_TOKEN: ${{ github.token }}
    VERSION: ${{ inputs.version }}
    PACKAGE: ${{ inputs.package-name }}
    BUILD_ID: ${{ inputs.build-id }}
```

::

> [!NOTE]
> The templates pass inputs through `env`, so an input cannot inject shell commands. The pull request template also needs **Allow GitHub Actions to create and approve pull requests**.

## See also

- [GitHub Action reference](/docs/5.x/reference/github-actions): inputs, outputs, and runtime behavior.
- [Review the build](/docs/5.x/integrations/ci#review-the-build) and [install the build](/docs/5.x/integrations/ci#install-the-build).
