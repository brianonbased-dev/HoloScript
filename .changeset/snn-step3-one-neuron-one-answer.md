---
'@holoscript/core': minor
'@holoscript/snn-webgpu': minor
---

SNN plan step 3 ("one neuron, one answer"): route HoloScript networks compiled via NIRCompiler to @holoscript/snn-webgpu (preserving v_reset, v_rest alias, dt, and refractory_period in NIR LIF nodes), add clocksmith's three frozen LIF determinism test cases as examples/neuromorphic/04-clocksmith-lif-determinism.holo (MIT attribution to clocksmith/fawn), and add the tolerance-contract acceptance and planted-fault suite. Tests are staged and not yet run on this box; no Electron or GPU results are claimed.
