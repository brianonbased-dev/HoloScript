# Synthetic values in these vectors

Everything under this folder is made up for testing. Two values could be mistaken for real ones:

- `1111111111111111111111111111111111111111` (forty 1s): the `git_sha` of the example subject and the
  `reviewed_sha` of the example second-seat reviews. **Synthetic. Not a real commit.**
- `2222222222222222222222222222222222222222` (forty 2s): a different, equally synthetic sha, used to
  test "review at the wrong sha".

The digests of the small files in `files/` are real digests of those toy files; the files are examples,
not real logs, reports, or contracts. The signing keys are test-only (see `TEST-KEYS.md`).

These shas were left as they are, and marked here and in `manifest.json` (`synthetic_values`), so that
marking them did not change any receipt hash.
