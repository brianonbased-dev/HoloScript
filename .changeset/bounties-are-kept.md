---
'@holoscript/framework': patch
'@holoscript/mcp-server': patch
---

HoloMesh team bounties survive a restart. They were saved empty, and a team saved that way also broke the bounty and team lists. Bounties are now plain records on the team, and `BountyManager` can work on a list it is given. Bounty ids are no longer a running number, so a new bounty never gets the submissions or votes of an old one. A bounty is claimed once and paid once, also when two servers act at the same moment.
