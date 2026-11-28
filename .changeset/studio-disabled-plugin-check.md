---
'@kubb/studio': patch
'@kubb/cli': patch
---

Check a disabled plugin's block before Kubb Studio enables or removes it. The `// kubb:disabled <package> <lines>` marker is trusted only when every line it counts is a comment inside the config entry and the lines parse as a call of that package. Otherwise the edit is refused and the file stays as it is, so a hand-edited block can no longer make an edit uncomment or delete the wrong lines. A marker must name a valid package.
