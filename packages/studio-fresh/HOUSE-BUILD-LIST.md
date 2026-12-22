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
| 7 | falling and bumping into things | step 3 |
| 8 | reacting to what happens | step 3 |

## Weather and small bits

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 9 | rain, smoke, sparks and other particles | renderer |
| 10 | rain | renderer |
| 11 | snow | renderer |
| 12 | clouds | renderer |
| 13 | weather | renderer |
| 14 | wind | renderer |
| 15 | time of day | renderer |

## Step 4 and other scene building

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 16 | repeating things by rule | step 4 |
| 17 | things that appear only sometimes | step 4 |
| 18 | scattering many things | step 4 |
| 19 | ground made of hills | step 4 |
| 20 | hiding a whole group | step 4 |
| 21 | this kind of movement | step 4 |

## Looks

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 22 | writing on a thing | renderer |
| 23 | reflections | renderer |
| 24 | screen effects like bloom | renderer |
| 25 | a flat or moving camera | renderer |

## Bigger jobs, each its own decision

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 26 | sound | ask Joseph |
| 27 | pictures and models from files | ask Joseph |
| 28 | buttons and menus | ask Joseph |
| 29 | throwing things | ask Joseph |
| 30 | resizing by hand | ask Joseph |
| 31 | characters that think for themselves | ask Joseph |
| 32 | playing together with others | ask Joseph |
| 33 | remembering changes | ask Joseph |

## Built, but not when written this way

| # | Cannot show yet | Where the work is |
| --- | --- | --- |
| 34 | fog written this way | renderer |
| 35 | a sky written this way | renderer |
| 36 | shadows written this way | renderer |
