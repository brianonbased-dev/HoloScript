# House build list

What people can ask new Studio for that its 3D window cannot show yet, in the order the window lane
suggests building it. Studio names these on the page when a scene asks for one.

Every line comes from `NOT_YET` in `lib/whatStudioShows.ts`, and `test/what-studio-shows.test.ts`
fails if a line is in one and not the other. To finish an item: build it in the renderer, move its
words from `NOT_YET` to the list of what shows, and take its row out here.

**How it reaches the house board:** it does not get there by itself. The coordinator copies the next
rows to the board. The order is a suggestion, not a count of what people ask for: Studio keeps no
record of what anyone asked.

## Step 3: when this, then that (needs a written proposal and Joseph's yes first)

Clicking and pointing are built for changes to how things look and move
(docs/proposals/when-this-then-that.md, approved 2026-12-22). Rows 1 and 2 are what is left of them:
sounds, score, functions, sums and `if` inside a reaction, other spellings (`on_tap`, `on_press`),
and reactions on a light, a group or the short form of a shape (`sphere "Ball" { }`).

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 1 | reacting to a click | step 3 |
| 2 | reacting when pointed at | step 3 |
| 3 | picking things up | step 3 |
| 4 | changing from one state to another | step 3 |
| 5 | changes over time | step 3 |
| 6 | moving along a path | step 3 |
| 7 | something happening when things bump | step 3 |
| 8 | reacting to what happens | step 3 |

Falling is built (2026-12-24): `@physics` things fall, land, bump, bounce and are pushed along by
somebody walking. What is left of it needs work in the house physics (`packages/engine`): only balls
roll, so a box lands and slides but never tips over, and a pile cannot be knocked down.

## Playing a box by hand

A box can be opened, seen, turned round and changed in Studio, not played. Row 9 is what is left of
turning the view: gliding to a stop (`damping`) and limits set outside the `camera` block. The phone's rules for sliding, turning
and locking exist on the coordinator's machine; these rows should reuse them, not write them again.

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 9 | a special way of turning the view | renderer |
| 10 | touching parts to slide, turn or lift them | reuse the phone's rules |
| 11 | finding things, keeping them and using them | reuse the phone's rules |
| 12 | taps you can feel | phones only |

## Weather and small bits

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 13 | rain, smoke, sparks and other particles | renderer |
| 14 | rain | renderer |
| 15 | snow | renderer |
| 16 | clouds | renderer |
| 17 | weather | renderer |
| 18 | wind that comes and goes | renderer |
| 19 | time of day | renderer |

## Step 4 and other scene building

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 20 | repeating things by rule | step 4 |
| 21 | things that appear only sometimes | step 4 |
| 22 | scattering many things | step 4 |
| 23 | ground made of hills | step 4 |
| 24 | hiding a whole group | step 4 |
| 25 | this kind of movement | step 4 |
| 26 | things that squash and bend | step 4 |

## Looks

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 27 | writing on a thing | renderer |
| 28 | reflections | renderer |
| 29 | screen effects like bloom | renderer |
| 30 | a flat or moving camera | renderer |

## Bigger jobs, each its own decision

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 31 | sound | ask Joseph |
| 32 | pictures and models from files | ask Joseph |
| 33 | buttons and menus | ask Joseph |
| 34 | throwing things | ask Joseph |
| 35 | resizing by hand | ask Joseph |
| 36 | characters that think for themselves | ask Joseph |
| 37 | playing together with others | ask Joseph |
| 38 | remembering changes | ask Joseph |

## Built, but not when written this way

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 39 | fog written this way | renderer |
| 40 | a sky written this way | renderer |
| 41 | shadows written this way | renderer |
| 42 | falling written this way | renderer |
