// Smart Gallery (.hs)
// The rooms and paintings are in the `.holo`, tapping and grabbing in the `.hsplus`.
// `.hs` has no scene. It decides: here, who may come in and how bright it is.

// 1: come in, 0: wait
function admit(visitors: i32, capacity: i32): i32 {
  if (visitors < capacity) { return 1 }
  return 0
}

// Percent. Paintings fade, so a room without visitors is dim.
function brightness(visitors: i32, evening: bool): i32 {
  if (visitors == 0) { return 10 }
  if (evening) { return 60 }
  return 100
}

// The last place is free, and it is evening: 60.
function main(): i32 {
  if (admit(24, 25) == 0) { return 0 }
  return brightness(25, true)
}
