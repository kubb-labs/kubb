---
'@kubb/adapter-oas': patch
---

Running `kubb` locally with a Kubb Studio S3 `input` (`s3+<bucket id>/<key>`) now fails with a clear error. That input only works in runs Studio starts, so run it from Studio or point `input` at a file or URL.
