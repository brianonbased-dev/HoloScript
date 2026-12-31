// Urban planning: is a proposal enacted
// It has to be within the budget first; then the residents decide.
// The scene is in `10-urban-planning-governance.holo`, how it behaves in `10-urban-planning-governance.hsplus`; this is what it decides.

// 0: not enough have voted, 1: enacted, 2: rejected, 3: over the budget
function decide(cost: i32, budget: i32, votesFor: i32, votesAgainst: i32, residents: i32): i32 {
  if (cost > budget) { return 3 }
  if ((votesFor + votesAgainst) * 2 < residents) { return 0 }
  if (votesFor > votesAgainst) { return 1 }
  return 2
}

// Everyone wants it, and there is no money for it: 3.
function main(): i32 {
  return decide(120, 100, 40, 0, 40)
}
