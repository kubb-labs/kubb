---
layout: doc
title: kubb telemetry - Show or change the telemetry setting
description: Command reference for kubb telemetry. Show whether this machine sends anonymous telemetry, and enable or disable it.
outline:
  - 2
  - 3
order: 10
navigation:
  title: kubb telemetry
  icon: i-iconoir-antenna
---

# kubb telemetry

`kubb telemetry` shows whether this machine sends [telemetry](/docs/5.x/reference/telemetry), and turns it on or off.

```shell [Usage]
kubb telemetry [action]
```

## Arguments

| Argument   | What it does                                                    |
| ---------- | --------------------------------------------------------------- |
| `[action]` | `status`, `enable`, or `disable`. Without it, `status` is used. |

## Examples

```shell [Terminal]
kubb telemetry status
kubb telemetry disable
kubb telemetry enable
```

## Where the setting is stored

The setting is one file per machine, `~/.kubb/telemetry.json`, or `telemetry.json` in `KUBB_HOME`. It applies to every project on the machine.

`DO_NOT_TRACK` and `KUBB_DISABLE_TELEMETRY` win over the stored setting: with one of them set, Kubb sends nothing after `kubb telemetry enable` too.

## Exit codes

| Code | Meaning                                          |
| ---- | ------------------------------------------------ |
| `0`  | The setting was shown or saved.                  |
| `1`  | The setting could not be saved.                  |
| `2`  | The action is not `status`, `enable`, `disable`. |
