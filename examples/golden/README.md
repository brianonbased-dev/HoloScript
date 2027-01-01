# Golden examples: things you can touch

A golden example is a small scene whose answer was worked out on paper first. The program has to match the paper,
not the other way round. `packages/r3f-renderer/src/__tests__/golden.test.ts` reads the scene from its file,
compiles it and lets it go, as Studio does.

After any change to the language, the physics or what things are made of, run it:

```
cd packages/r3f-renderer && npx vitest run src/__tests__/golden.test.ts
```

## `slopes.holo`, after half a second

`g` is 9.81 m/s². The physics starts half a step late, so `t` is 0.4972 s.

| | | Sum | Paper | Run | May be off by |
|---|---|---|---|---|---|
| P2 | An apple falls | `g t² / 2` | 1.213 m | 1.213 m | 1% |
| P3 | Wood on a wooden slope of 20° | `tan 20° = 0.36`, less than 0.5 | stays | 0.0000 m | 0.5 mm |
| P4 | Wood on a wooden slope of 35° | `g (sin 35° - 0.5 cos 35°) t² / 2` | 0.199 m | 0.199 m | 1% |
| P5 | An apple rolls down 20° | `5/7 g sin 20°`, less what rolling loses | 0.237 m | 0.243 m | 4% |
| P6 | An apple slips on ice at 30° | `g (sin 30° - 0.05 cos 30°)`, less the same | 0.478 m | 0.491 m | 4% |

**What is a guess.** How well each thing grips (wood 0.5, apple 0.4, ice 0.05) is the house's own number. So is what
rolling loses: 0.35 m/s² and 0.4 of its speed each second. With nothing lost, the apple in P5 would go 0.296 m. The
run is some 2.5% ahead of the paper in P5 and P6; why has not been found out.

**What this does not show.** The sums check that the program does what these numbers ask for. They do not check the
numbers against real fruit. Blocks never tip over here, and these two would not in life either: they are as wide as
they are high, and tip only past 45°.

## What the scenes are compiled to

The same test keeps what ten scenes of fruit and wood are compiled to, in `src/__tests__/golden/`. If one changes,
look at what changed before you take it. `npx vitest run src/__tests__/golden.test.ts -u` takes it.

## Still without a golden example

Melting, drying, browning, ripening gas, mould, spreading, damp wood, wet, threads and beetles have tests of their
own, but no scene file with answers worked out on paper first. No other AI family has checked the sums above yet.
