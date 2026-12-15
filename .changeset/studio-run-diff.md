---
'@kubb/studio': minor
---

With `allowRead`, a generation result now includes `diff`: a short patch of the files the run changed, compared with the output the runner kept from the run before it. Kubb Studio uses it to show what a run changed without computing the diff itself.
