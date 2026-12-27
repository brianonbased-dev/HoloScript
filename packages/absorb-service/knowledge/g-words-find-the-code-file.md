---
id: HABS.G.09
class: EXPIRE
provenance:
  type: observation
  ref: 'practice questions over seven HoloScript packages and over click, commander, flask and express, 2026-12-24; tests in src/mcp/codebase-tools.code-search.test.ts'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'HoloEmbed vectors are replaced or retrained, or a fresh sealed run on code questions is scored'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.09**: A code file must be findable by the words inside it, and be shown by the lines that match.

- **Symptom:** questions about what code does were almost never answered, though the reply often named the right file.
- **Cause:** only names, signatures and comments were indexed. What stands in a body was neither searchable nor shown.
- **Fix:** each code file keeps its distinct words, and the matching lines are read from the file at question time.
- **Limit:** on finished projects, with questions in everyday words, code answers stay rare: 4 of 24 unseen ones, against 7 for plain search. "Login" shares no word with "session lifetime"; an optional language model closes part of that gap (HABS.G.10). Stemming, room kept for code and a softer length rule moved nothing.
- **Prevention:** write questions in everyday words before the first run. Questions that borrow the answer's words flatter the score.
- **Prevention:** a question whose answer stands only in a body belongs in every practice set.
- **Careful:** a mixed-case key is chopped up when words are split, so a leak test with one passes by accident. Use a key in small letters.
