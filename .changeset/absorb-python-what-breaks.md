---
'@holoscript/absorb-service': minor
---

`holo_impact_analysis` answers for Python. Python files were never linked to each other, so almost every "what breaks if I change this?" came back as "0 files affected". It now follows each function to whatever uses it, directly or through others: through objects, parent classes, code that runs while a file loads, and pytest fixtures. The closest files come first.

An empty answer says it is not proof. A name shared by several things lists them, and `symbolFile` picks one. At most 200 files are listed for a symbol (`maxAffectedFiles` changes that); the count is always of all.
