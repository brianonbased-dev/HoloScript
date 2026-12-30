# Proposal: scale_parts

Status: a draft by Claude (Anthropic), 2026-12-30. The owner chose "a part keeps its own size, with the option of the other".
The word itself waits for a family that did not write it.
The language spec's [no-break policy](../spec/holoscript-spec-v0.1.md#no-break-policy) asks for this page first.

## What changes

One new setting of an object, `scale_parts: true`: the size of a thing is that of its parts too.
Without it a part keeps its own size, in every target.

## Why

- Studio kept the size of a part. The browser runtime and the exports stretched it. One scene looked different in two places.
- In this repository 37 scenes, with 251 sized things that have parts, could look different.
- What people see while they build is Studio, so its rule is the rule.
- Most 3D programs stretch the parts, and sometimes that is what is wanted: a whole model made twice as large by one number.

## What breaks

A scene that was made for the browser runtime or an export, and counts on its parts being stretched, looks different until it says
`scale_parts: true`. That is why the no-break policy asks for a decision, and the owner made it on 2026-12-30.

## Why this word

- `inherit_parent` (in `@transform`) says whether a place is counted from the thing around it, which is another matter.
- A `spatial_group` with a `scale` does the same for all that is in it, and stays as it is. It needs the thing to be written again as a group.
- `scale` is the word people know already, and `parts` is what the docs call them.

## Rules

- The thing that has the parts says it, and it is about those right inside it.
- Only `true` counts. Anything else is as if it were not said.
- When an animation makes a thing grow, its parts grow as much, with or without the word.
