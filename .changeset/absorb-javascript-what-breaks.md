---
'@holoscript/absorb-service': minor
---

`holo_impact_analysis` answers "what breaks if I change this?" for JavaScript and TypeScript from the code itself. It follows a function through imports, package and short folder names, classes and their children, and through objects whose type the TypeScript compiler knows; where the type is unknown, every method of that name counts. On two projects used to build it, it names 96% and 97% of the test files that really break, and more than half of what it names is right; before, it named none for 38 of 40 changes. When not all files fit in the reply, tests are kept first. A project with more than 2,000 such files is answered from the call graph as before, and the answer says so.
