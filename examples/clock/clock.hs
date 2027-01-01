// clock.hs: one turn of the drum lasts 12 hours, and a beat is one second.
export function holds(turns: i32): i32 { return turns * 12 * 3600 }
// One turn of the striking drum is 78 blows: 1 + 2 + ... + 12.
export function blows(turns: i32): i32 { return turns * 78 }
// 0 resting, 1 going, 2 less than a day left, 3 the weight has landed
export function stage(going: bool, left: i32): i32 {
  if (left < 1) { return 3 }
  if (going) {
    if (left < 24 * 3600) { return 2 }
    return 1
  }
  return 0
}
