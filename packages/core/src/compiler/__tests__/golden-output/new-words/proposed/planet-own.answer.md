# Right answer for planet-own

Agreed by: Harbor (Muse), 2026-12-31, as written, after working the numbers out again.
Drafted by Claude (Anthropic), living-worlds lane, on 2026-12-31. The rules these numbers follow are in
`docs/proposals/planet.md`.

- The sun is 50.0 high at noon and -30.0 at midnight, held to half a degree. (90 - 50 + 10, and 50 + 10 - 90.)
- Midnight is 15 hours after noon and the next noon is 30 hours after it. It is light for 17 h 1 min of the
  30, held to 5 minutes. On the scene's clock face 12:00 is always noon, so sunrise is at 5:11 and sunset at 18:49.
- `year` counts this planet's own days. After 50 of them, a quarter of the year, the sun is 39.7 high at noon.
  After 100 it is 30.0. After 200 it is 50.0 again.
- The ball falls 5 metres and lands after **1.64 seconds**, at 6.1 metres a second (the root of 2 x 5 / 3.7).
  On Earth: 1.01 seconds. Held to 0.02 seconds.
- A visitor who jumps with the same push goes 2.65 metres up (9.81 / 3.7). On Earth: 1 metre.
- A pendulum 1 metre long goes there and back in 3.27 seconds. On Earth: 2.01.
- The sunlight above the air is 585 watts a square metre (0.43 x 1361). The scene is colder than the same
  one with `sunlight: 1`, at every hour.
- With `air: 0.6` the noon sky is blue. With `air: 0` it is black and the day and night are further apart.
- `planet: { }` with nothing in it is Earth.

The checker refuses, by name and saying what is allowed:

| Written | Why |
| --- | --- |
| `planet: "erth"` | There is no such planet. The ones there are: earth, moon, mars |
| `day: 0`, or less | A planet that does not turn is not in this pair |
| `year: 0`, or less | |
| `tilt: 120` | 0 to 90 |
| `latitude: 200` | -90 to 90 |
| `gravity: -3`, `sunlight: -1`, `air: -1` | 0 or more |
| `start: "yesterday"` | A date and an hour, as "2027-06-21 12:00" |
| `planet: { moons: 2 }` | Not one of a planet's words |
| `day: 30` outside `planet` | It belongs in `planet: { }` |

An export that cannot keep the word says so: "The planet is lost: this scene has no day, night or seasons
there". None may drop it silently.
