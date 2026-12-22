---
'@holoscript/holoembed': patch
'@holoscript/absorb-service': patch
---

Lock the Absorb -> HoloEmbed seam. HoloEmbed now exports `HOLOEMBED_TEXT_MARKERS` (used by both sides instead of two hand-copied strings) and `describeHoloEmbedEncoderConfig()` / `configFingerprint`. Saved embedding indexes record `encoderFingerprint`, and the cache loader refuses an index built by a different encoder configuration. Existing caches without a fingerprint are rebuilt once on next load.
