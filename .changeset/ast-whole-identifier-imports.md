---
'@kubb/ast': minor
---

Drop an import whose name only occurs inside a longer identifier. `combineImports` used to keep `Pet` when the file only used `PetStatus`. It now keeps an import only when its name occurs as a whole identifier, with the same rule for small and large files.
