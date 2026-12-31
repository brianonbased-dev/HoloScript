# Right answer for planet-beach

Agreed by: Harbor (Muse), 2026-12-31, as written, after working the numbers out again.
Drafted by Claude (Anthropic), living-worlds lane, on 2026-12-31. The rules these numbers follow are in
`docs/proposals/planet.md`.

Heights are degrees above the ground, held to half a degree. Below the ground is a minus number.

| Scene opens on | Sun at noon | Sun at midnight | Sunrise | Sunset | Light for |
| --- | --- | --- | --- | --- | --- |
| 21 June, as written | 80.4 | -33.6 | 4:55 | 19:05 | 14 h 11 min |
| 20 March | 57.0 | -57.0 | 6:00 | 18:00 | 12 h 0 min |
| 21 December | 33.6 | -80.4 | 7:05 | 16:55 | 9 h 49 min |

Times are held to 5 minutes. By hand: at noon the height is 90 - 33 + 23.4 in June, 90 - 33 in March and
90 - 33 - 23.4 in December.

- The scene opens at noon. Twelve seconds later it is midnight, and after 24 it is noon again, by itself.
- The sun comes up in the east (+x) and at noon stands in the south (+z). In June at noon it is seen
  towards (0, 0.986, 0.166). The pole's noon shadow points north and is 0.34 long (2 / tan 80.4). In
  December it is 3.0 long.
- With `latitude: -33` June is midwinter: the noon height is 33.6, and the sun stands in the north.
- While the sun is below the ground it lights nothing. The sky keeps some light until the sun is 18 below.
- The air is warmest between 12:00 and 17:00, and coldest within an hour and a half of sunrise.
- Its warmth, in °C, on a day a few days into the run:

| | Coldest | Warmest | Between them |
| --- | --- | --- | --- |
| June | 14 to 29 | 19 to 43 | 4.9 to 14.5 |
| December | 4 to 13 | 16 to 22 | 6 to 15 |

  These are San Diego (32.7 north) and Phoenix (33.4 north), NOAA daily records 1991 to 2020: June 16.9 and
  21.7, 25.8 and 40.2; December 9.7 and 18.6, 7.3 and 19.1. About three
  degrees are allowed outside them, except between coldest and warmest in June, which is as measured.
- Gravity is 9.81, as it is today.
- The same program run twice gives the same numbers, each and every one.

Without the marked lines the scene is what it is today, to the last number.
