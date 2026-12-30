---
id: HABS.G.19
class: EXPIRE
provenance:
  type: observation
  ref: 'practice on 320 opened questions about 14 projects, and the opened Scrapy questions, which nothing was tuned on, by Claude, 2026-12-28; tests in src/engine/__tests__/house-search.test.ts'
  date: 2026-12-28
trigger:
  kind: event
  detail: 'the next blind run is scored, or bestLines or describePlace changes'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.19**: Show the lines that answer, not the passages they stand in.

- **What was too long:** of about 2,790 characters per reply, 800 were labels around the text. A typical answer needs 35.
- **What works:** pick single lines from the 12 best passages and the 4 best telling lines, until the reply holds 800 characters. A line counts what it says itself plus what its passage was worth. A line next to one already shown counts a little more.
- **Result:** 0.49 times as long as plain search's replies on practice, 0.50 on Scrapy. "Not here" answers did not change.
- **The price:** fewer right answers. Practice went from 187 to 162 of 320 (plain search 83), Scrapy from 21 to 18 of 40 (plain search 5). `whole: true` gives the long reply back.
- **What did not work:** cutting whole passages at the limit gave about 145 of 320. Learned weights did no better than these simple rules (157 against 158, tested on projects they had not seen).
- **Faults found on the way:** a line two files share was dropped from the second together with what differs beside it; a heading was cut off from the text below its empty line; neighbours that say nothing pulled in more such neighbours.
- **Still weak:** on small projects plain search is faster, 1.2 to 2.5 times, so a sealed test on one would fail on time. On pytest the time was 0.52 to 0.69 of plain search's from run to run, close to the 0.70 allowed. Replies from the optional language model are still long.
- **Blind (2026-12-28):** it failed. Shorter and faster, more right answers, but the needed file was named less often than by plain search. HABS.G.20 has the cure; numbers above are from before it.
- **Prevention:** measure the whole reply as it is sent, labels included, before making the text shorter.
