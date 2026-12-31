// Sci-fi co-creation: is one group taking over the story
// The gap between the group with the most and the one with the least may be half of the most.
// The scene is in `09-scifi-cocreation-metaverse.holo`, how it behaves in `09-scifi-cocreation-metaverse.hsplus`; this is what it decides.

function most(a: i32, b: i32, c: i32): i32 {
  var top: i32 = a
  if (b > top) { top = b }
  if (c > top) { top = c }
  return top
}

function least(a: i32, b: i32, c: i32): i32 {
  var low: i32 = a
  if (b < low) { low = b }
  if (c < low) { low = c }
  return low
}

function isImbalanced(a: i32, b: i32, c: i32): bool {
  let top: i32 = most(a, b, c)
  return (top - least(a, b, c)) * 2 > top
}

// 10, 8 and 4: the gap is 6, and 5 is allowed. So 1.
function main(): i32 {
  if (isImbalanced(10, 8, 4)) { return 1 }
  return 0
}
