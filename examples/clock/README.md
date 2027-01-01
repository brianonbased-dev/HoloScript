# Striking clock

A wall clock that keeps time and strikes the hours. It uses all three HoloScript files as one scene.

| File           | Owns                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `clock.holo`   | The parts: which wheel drives which, how many teeth each has, what hits the bell |
| `clock.hsplus` | What a tap does: push, wind, hold, strike, hush                                  |
| `clock.hs`     | The sums: how long a wound weight lasts, and when it needs winding               |

No speed, ratio or timer is written anywhere. Every wheel's turn comes from the teeth, and one count of
beats moves all of it. It strikes 1 to 12 because the teeth of one wheel are 1 to 12 long:

```holo
object "Count wheel" using "Wheel" { teeth: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] size: 0.076 }
```

## Try it

Open it in HoloScript Studio (`packages/studio-fresh`): paste `clock.holo`, then `clock.hsplus`, then
`clock.hs`, one after the other, in one go. Tap the pendulum to start it. Tap the lever to hear it strike.

## Check it

```bash
pnpm --filter @holoscript/studio-fresh exec vitest run test/clock-example.test.ts
```

The test reads these three files and runs twelve hours. It counts 78 blows, then cuts the 78-tooth wheel
with 77 teeth and expects the hours to come out wrong.

## What it does not do

- It does not know the real time. It always opens at ten past ten.
- Teeth are counted, not pressed on: there is no force between them.
- It runs in the browser window Studio uses. No other export target has been checked with it.
- The time between blows, the bell's sound and the size of the hammer are guesses.

The going wheels follow a clock by Joseph Knibb, about 1675 (British Museum 1958,1006.2100). The way it
strikes is the traditional one and is not new.
