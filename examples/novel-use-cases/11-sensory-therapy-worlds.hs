// Sensory therapy worlds: which sessions are a milestone
// A session is one when the guest felt more than 0.75 at ease.
// The scene is in `11-sensory-therapy-worlds.holo`, how it behaves in `11-sensory-therapy-worlds.hsplus`; this is what it decides.

function milestones(before: i32, comfort: f64): i32 {
  if (comfort > 0.75) { return before + 1 }
  return before
}

// 0.6, 0.75 and 0.9: only the last is above it: 1.
function main(): i32 {
  var count: i32 = milestones(0, 0.6)
  count = milestones(count, 0.75)
  count = milestones(count, 0.9)
  return count
}
