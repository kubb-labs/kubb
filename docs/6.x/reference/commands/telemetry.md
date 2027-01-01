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

`kubb telemetry` shows whether this machine sends [telemetry](/docs/6.x/reference/telemetry), and turns it on or off.

```shell [Usage]
kubb telemetry [action] [options]
```

## Actions

Without an action, `kubb telemetry` runs `status`.

| Action    | What it does        |
| --------- | ------------------- |
| `status`  | Shows the setting   |
| `enable`  | Turns telemetry on  |
| `disable` | Turns telemetry off |

## Examples

```shell [Terminal]
kubb telemetry status
kubb telemetry disable
kubb telemetry status --json
```

## JSON output {#json-output}

`--json` prints the setting after the action, as one `telemetry` object:

```json [kubb telemetry status --json]
{ "telemetry": { "enabled": true, "disabledByEnv": false, "debug": false } }
```

| Field           | What it holds                                                            |
| --------------- | ------------------------------------------------------------------------ |
| `enabled`       | The stored setting, `true` when none is stored                           |
| `disabledByEnv` | Whether `DO_NOT_TRACK` or `KUBB_DISABLE_TELEMETRY` turns telemetry off   |
| `debug`         | Whether `KUBB_TELEMETRY_DEBUG` prints the payload in place of sending it |

## Where the setting is stored

The setting is one file per machine, `~/.kubb/telemetry.json`, or `telemetry.json` in `KUBB_HOME`.

> [!NOTE]
> `DO_NOT_TRACK` and `KUBB_DISABLE_TELEMETRY` win over the stored setting. With one of them set, Kubb sends nothing, even after `kubb telemetry enable`.

## Exit codes

| Code | When                                               |
| ---- | -------------------------------------------------- |
| `0`  | The setting was shown or saved                     |
| `1`  | The setting could not be saved                     |
| `2`  | The action is not `status`, `enable`, or `disable` |
