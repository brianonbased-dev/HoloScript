// Sci-fi future vision: does a story branch become part of the story
// Nothing is decided before enough have voted; then more must be for it than against it.
// The scene is in `02-scifi-future-vision.holo`, how it behaves in `02-scifi-future-vision.hsplus`; this is what it decides.

// 0: still open, 1: approved, 2: rejected
function tally(votesFor: i32, votesAgainst: i32, quorum: i32): i32 {
  if (votesFor + votesAgainst < quorum) { return 0 }
  if (votesFor > votesAgainst) { return 1 }
  return 2
}

// Three of five have voted, and three are needed: 1.
function main(): i32 {
  return tally(2, 1, 3)
}
