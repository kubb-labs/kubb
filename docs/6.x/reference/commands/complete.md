---
layout: doc
title: kubb complete - Shell completion for the Kubb CLI
description: Command reference for kubb complete. Print the completion script for Bash, Zsh, fish, or PowerShell, so Tab completes commands and flags.
outline:
  - 2
  - 3
order: 11
navigation:
  title: kubb complete
  icon: i-iconoir-keyframes
---

# kubb complete

`kubb complete` prints the completion script of a shell. Once the script is installed, Tab completes the `kubb` commands, their flags, and values such as the log level.

```shell [Usage]
kubb complete <shell>
```

## Arguments

| Argument | Values                              | What it does                              |
| -------- | ----------------------------------- | ----------------------------------------- |
| `shell`  | `bash`, `zsh`, `fish`, `powershell` | The shell whose script the command prints |

## Install the script

::: code-group

```shell [Zsh]
mkdir -p ~/.zsh/completions
kubb complete zsh > ~/.zsh/completions/_kubb
# Once, in ~/.zshrc:
# fpath=(~/.zsh/completions $fpath)
# autoload -U compinit && compinit
```

```shell [Bash]
mkdir -p ~/.local/share/bash-completion/completions
kubb complete bash > ~/.local/share/bash-completion/completions/kubb
```

```shell [fish]
mkdir -p ~/.config/fish/completions
kubb complete fish > ~/.config/fish/completions/kubb.fish
```

```powershell [PowerShell]
kubb complete powershell | Out-String | Invoke-Expression
```

:::

- Restart the shell to load the script.
- Bash needs the `bash-completion` package.
- The script calls `kubb`, so `kubb` must be on your `PATH`. With a project-local install, run the commands above through your package manager, such as `npx kubb complete zsh`.
- The script asks `kubb` on each Tab, so it keeps up with Kubb updates and needs no reinstall.

## What it completes

| You type                     | Tab offers                              |
| ---------------------------- | --------------------------------------- |
| `kubb `                      | The commands, each with its description |
| `kubb add --`                | The flags of `kubb add`                 |
| `kubb generate --log-level ` | `silent`, `info`, `verbose`             |
| `kubb telemetry `            | `status`, `enable`, `disable`           |

Registry ids, such as `plugin-zod`, are not completed, since that would call the registry on every Tab.
