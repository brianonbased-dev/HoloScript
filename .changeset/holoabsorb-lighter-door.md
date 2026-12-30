---
'@holoscript/absorb-service': patch
'@holoscript/agent-protocol': minor
'@holoscript/core': minor
'@holoscript/holoembed': patch
'@holoscript/snn-webgpu': minor
---

`@holoscript/absorb-service/local` no longer loads `@holoscript/platform` or the whole of `@holoscript/snn-webgpu`.

New narrow entry points; the existing ones are unchanged:

- `@holoscript/core/parser/read`: `parse`, `parseHolo` and `parseHoloPartial`
- `@holoscript/agent-protocol/frame-declaration`
- `@holoscript/snn-webgpu/ensure-node-webgpu`
