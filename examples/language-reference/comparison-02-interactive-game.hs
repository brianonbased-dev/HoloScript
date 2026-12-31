// Cross-Format Comparison: Interactive Game (.hs)
// The targets are in the `.holo`, clicks and the clock in the `.hsplus`.
// `.hs` has no scene. It decides: here, the score.

function scoreAfter(score: i32, points: i32, hit: bool, secondsLeft: i32): i32 {
  if (secondsLeft <= 0) { return score }
  if (hit) { return score + points }
  return score
}

// Whole percent. Nobody who has not shot has missed: 0.
function accuracy(hits: i32, misses: i32): i32 {
  if (hits + misses == 0) { return 0 }
  return hits * 100 / (hits + misses)
}

// A hit, a miss, and a hit after the clock ran out: 10.
function main(): i32 {
  var score: i32 = scoreAfter(0, 10, true, 30)
  score = scoreAfter(score, 10, false, 12)
  score = scoreAfter(score, 10, true, 0)
  return score
}
