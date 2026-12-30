---
layout: doc
title: Integrate Kubb with Studio, CI, and build tools
description: See where Kubb runs besides the CLI, from Kubb Studio and CI builds to build tool plugins, openapi-import, and AI assistants, all from one kubb.config.ts.
outline: [2, 3]
order: 0
navigation:
  title: Overview
  icon: i-iconoir-view-grid
---

# Integrate Kubb with Studio, CI, and build tools

Every integration runs the same `kubb.config.ts` in a different place.

## Pick an integration

::card-group

:::card{title="Kubb Studio" icon="i-iconoir-cube" to="https://kubb.studio/docs/runners/connect-a-project"}
Connect a local project and review generated files in the browser.
:::

:::card{title="GitHub Actions" icon="i-simple-icons-githubactions" to="/docs/6.x/integrations/github-actions"}
Publish a package per pull request with Kubb Studio, or check the generated code without it.
:::

:::card{title="GitLab CI" icon="i-simple-icons-gitlab" to="/docs/6.x/integrations/gitlab"}
Publish a package per merge request with Kubb Studio, or check the generated code without it.
:::

:::card{title="Other CI providers" icon="i-iconoir-git-merge" to="https://kubb.studio/docs/builds/publish-from-ci"}
Run `kubb studio build` from any CI, then review and install the build.
:::

:::card{title="Build tools" icon="i-iconoir-hammer" to="/docs/6.x/integrations/build-tools"}
Generate when a Vite, webpack, Rollup, Rolldown, Rspack, esbuild, Farm, Nuxt, or Astro build starts.
:::

:::card{title="openapi-import" icon="i-simple-icons-typescript" to="/docs/6.x/integrations/openapi-import"}
Import a `*.openapi.yaml` spec in TypeScript and type-check the plugin output, without generated files.
:::

:::card{title="AI assistants" icon="i-iconoir-sparks" to="/docs/6.x/ai"}
Run Kubb from Claude Code, Cursor, or another assistant through the CLI or Kubb Studio.
:::

::
