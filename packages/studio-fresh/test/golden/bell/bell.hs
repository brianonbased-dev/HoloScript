// bell.hs: what right means. A beat is one second. The bell strikes each minute: 1, 2, 3, 4, and again.
export function struck_right(beats: i32, blows: i32): bool {
  if (beats % 60 < 30) { return true }
  let strikes: i32 = beats / 60
  let round: i32 = strikes / 4
  let last: i32 = strikes % 4
  return blows == round * 10 + last * (last + 1) / 2
}
