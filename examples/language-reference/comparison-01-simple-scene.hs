// Cross-Format Comparison: Simple Scene (.hs)
// The room and its three balls are in the `.holo`, what they do when touched in the `.hsplus`.
// `.hs` has no scene. It decides: here, whether a ball can be grabbed.

// Squared, so that no root is needed.
function distanceSquared(x: f64, y: f64, z: f64): f64 {
  return x * x + y * y + z * z
}

function canGrab(x: f64, y: f64, z: f64, reach: f64, alreadyHeld: bool): bool {
  if (alreadyHeld) { return false }
  return distanceSquared(x, y, z) <= reach * reach
}

// 0.6 to the side and 0.8 ahead is 1.0 away, and the arm reaches 1.2: 1.
function main(): i32 {
  if (canGrab(0.6, 0.0, 0.8, 1.2, false)) { return 1 }
  return 0
}
