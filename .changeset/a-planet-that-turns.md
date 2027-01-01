---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
---

A scene can say which planet it is on: `environment { planet: "earth" latitude: 33 start: "2027-06-21 12:00" }`, or `planet: { day: 30 gravity: 3.7 }` for one of your own. The sun then goes round by the scene's `clock`, nights are dark, seasons change, the air warms and cools, and things fall by that planet's gravity. What a scene writes itself (`temperature`, `humidity`, `fog`, `skybox`, `ambient_light`) is held still. A scene that says no planet is as it was.
