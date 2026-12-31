---
'@kubb/kit': patch
---

Diagnostics for a JSON spec are placed about four times faster. Kubb parsed a JSON spec a second time with the YAML parser to find the line and column of each diagnostic. It now reads the JSON text directly, which takes about 0.2 s less on the GitHub REST API spec. YAML specs are located as before.
