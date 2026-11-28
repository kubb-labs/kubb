---
'@kubb/studio': minor
---

Refuse a config save or an extension install, update, or remove with an `AgentMessage` constant, the way generations and file reads already do. A busy agent now gives the same `GENERATION_IN_PROGRESS`, `INSTALL_IN_PROGRESS`, or `SAVE_IN_PROGRESS` text for every command, and the extension results name the missing `permission`. New constants cover the other refusals, such as `CONFIG_EDIT_NOT_ALLOWED` and `INSTALL_NOT_ALLOWED`.

The `reason` text of these refusals changes, so Kubb Studio should match the `AgentMessage` constants instead of the old free text.
