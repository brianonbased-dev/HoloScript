---
'@holoscript/core': patch
---

`validate` names what is not read inside a setting of a `.hsplus` or `.holo` pipeline: `retry: { timeout: 15kg }` and `retry: { mx: 5 }` gave three retries without a word. The same holds for `auth`, `pagination`, `dedup`, `batch` and `on_error`, for a value of another kind (`max: three`), and for a misspelled setting of the pipeline itself (`shedule:`). A `timeout` in `params` is no longer taken for a time.
