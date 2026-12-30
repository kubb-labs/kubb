---
layout: doc
title: Extension docs - The docs folder kubb.dev renders
description: 'Reference for the docs folder a Kubb plugin or adapter ships on npm: the files kubb.dev renders, titles, guide ids, and the Markdown.'
outline:
  - 2
  - 3
order: 16
navigation:
  title: Extension docs
  icon: i-iconoir-book
---

# Extension docs

An extension's `docs/` folder, next to the [extension manifest](/docs/6.x/reference/kit/manifest), becomes its pages on kubb.dev. The registry reads it from the pinned version's npm tarball or GitHub release, so list `docs` in `package.json` `files`.

## Files

| File                  | Page under `/extensions/<owner>/<slug>` | Required |
| --------------------- | --------------------------------------- | -------- |
| `docs/overview.md`    | `/`                                     | Yes      |
| `docs/options.md`     | `/options`                              | No       |
| `docs/guides/<id>.md` | `/guides/<id>`                          | No       |

Without `docs/options.md`, kubb.dev builds the options page from the manifest's [`options`](/docs/6.x/reference/kit/manifest#option-entries). Other files are ignored, and a file over 256 KiB is skipped and reported.

## Title and description

Start each file with a `#` title line, no frontmatter, then the description paragraph. Guides show it on their card, in the filter, and as meta description, while the overview uses the manifest's `description`. Any other block first (heading, list, table, quote, fence, component, rule, or `<` line) leaves none.

## Guides

| Rule      | Detail                                                 |
| --------- | ------------------------------------------------------ |
| File name | Kebab case, such as `base-url.md`. The id drops `.md`. |
| Order     | By file name.                                          |
| Limit     | 50 per version. Validation reports the rest.           |
| Listing   | Needs a title, description, and kebab-case id.         |

## Markdown

Use absolute `https://` link and image URLs. A fence can carry a title, such as ` ```ts [kubb.config.ts] `. A ` ```tree ` fence renders a file structure as a file tree. Validation reports what does not render.

| Renders                                                                                                     | Does not render                                                        |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The callouts `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, and `> [!CAUTION]`                  | Raw HTML outside code, except an autolink such as `<https://kubb.dev>` |
| `::code-group`, `::field-group` with `:::field`, `::steps`, `::code-collapse`, `::tabs` with `:::tabs-item` | `<!--@include-->` lines, twoslash code fences, and any other component |

## What the overview covers {#overview}

Cover, in sentence case and plain language ([example](/docs/6.x/how-to/publish-a-plugin#write-the-docs)):

1. What the extension does, in one or two paragraphs.
2. How it works, if not obvious.
3. The setup it needs, such as other plugins.
4. Options worth explaining, and known limits.

Skip em dashes, badges, changelogs, license text, and marketing.

> [!IMPORTANT]
> Say so when the package runs an install script, uses the network, or touches files outside its output path.

> [!WARNING]
> Validation fails for an overview containing `kubb add`, `npm install`, `npm i`, `pnpm add`, or `yarn add` anywhere, code blocks included. The page already shows how to install.
