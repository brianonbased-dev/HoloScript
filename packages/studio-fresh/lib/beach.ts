/**
 * Two ready-made worlds to walk in: a beach, and a forest behind its door, made of shapes and
 * colours only. No file, no address.
 * One press opens it as the visitor's own scene, standing in it, with no sign-in and no request.
 *
 * BEACH_SCENE is what readScene() makes of BEACH_CODE, kept here for the same reason as the
 * starter's (starterWorkspace.ts). test/beach.test.ts holds the two together: change the text, and
 * it prints the data to put here.
 */
export const BEACH_CODE = `composition "Beach" {
  /* What people can do here. Buttons, keys, hints and help are all made from it. */
  way "Walk the beach" {
    icon: "walk"
    @body {}
    @view { kind: "first_person", also: ["third_person"] }
    @moves { walk, run, jump, crouch, prone, fly, interact }
  }
  way "Be the coconut" {
    icon: "coconut"
    @body { of: "Coconut", control: "ride" }
    @view { kind: "inside", also: ["third_person"] }
  }
  way "Look over it" { icon: "over" @view { kind: "overview", also: ["free"] } }
  /* Earned by finding the shell. */
  way "Be the crab" {
    icon: "crab"
    locked_until: "reach:Shell"
    @body { of: "Crab" }
    @view { kind: "third_person", also: ["first_person"] }
    @moves { walk, run, jump }
  }
  environment { skybox: "day" ambient_light: 0.7 shadows: true }
  camera "perspective" { position: [0.4, 1.7, 7] look_at: [1.4, 1.2, -2] }
  object "Sun" { type: "directional_light" intensity: 1.6 position: [6, 12, 8] }

  /* The sand slopes down under the water, so you can wade in. */
  object "Sand" { geometry: "cube" position: [0, -0.25, 4] scale: [40, 0.5, 16] color: "#f4e4c1" }
  object "Shore" { geometry: "cube" position: [0, -0.985, -10.93] rotation: [-6, 0, 0] scale: [40, 0.5, 14] color: "#ecd9b0" }
  object "Sea" { geometry: "cube" position: [0, -0.5, -31.5] scale: [120, 0.5, 50] color: "#1a86ad" opacity: 0.85 physics: false }
  object "Foam" { geometry: "cube" position: [0, -0.24, -6.3] scale: [40, 0.03, 0.35] color: "#ffffff" physics: false }

  object "Trunk1" { geometry: "cylinder" position: [3.4, 1.8, 1] scale: [0.36, 3.6, 0.36] color: "#8b6914" }
  object "Leaves10" { geometry: "sphere" position: [3.4, 3.7, 1] scale: [1.7, 0.7, 1.7] color: "#228b22" }
  object "Leaves11" { geometry: "sphere" position: [4.2, 3.45, 1.2] scale: [1.7, 0.7, 1.7] color: "#228b22" }
  object "Leaves12" { geometry: "sphere" position: [2.6, 3.45, 1.1] scale: [1.7, 0.7, 1.7] color: "#228b22" }
  object "Leaves13" { geometry: "sphere" position: [3.5, 3.45, 1.8] scale: [1.7, 0.7, 1.7] color: "#228b22" }
  object "Trunk2" { geometry: "cylinder" position: [-5, 2.3, -1] scale: [0.36, 4.6, 0.36] color: "#8b6914" }
  object "Leaves20" { geometry: "sphere" position: [-5, 4.7, -1] scale: [1.7, 0.7, 1.7] color: "#2e8b57" }
  object "Leaves21" { geometry: "sphere" position: [-4.2, 4.45, -0.8] scale: [1.7, 0.7, 1.7] color: "#2e8b57" }
  object "Leaves22" { geometry: "sphere" position: [-5.8, 4.45, -0.9] scale: [1.7, 0.7, 1.7] color: "#2e8b57" }
  object "Leaves23" { geometry: "sphere" position: [-4.9, 4.45, -0.2] scale: [1.7, 0.7, 1.7] color: "#2e8b57" }
  object "Trunk3" { geometry: "cylinder" position: [6.6, 2.0, 4] scale: [0.36, 4, 0.36] color: "#8b6914" }
  object "Leaves30" { geometry: "sphere" position: [6.6, 4.1, 4] scale: [1.7, 0.7, 1.7] color: "#3cb371" }
  object "Leaves31" { geometry: "sphere" position: [7.4, 3.85, 4.2] scale: [1.7, 0.7, 1.7] color: "#3cb371" }
  object "Leaves32" { geometry: "sphere" position: [5.8, 3.85, 4.1] scale: [1.7, 0.7, 1.7] color: "#3cb371" }
  object "Leaves33" { geometry: "sphere" position: [6.7, 3.85, 4.8] scale: [1.7, 0.7, 1.7] color: "#3cb371" }

  /* These fall when the beach opens. Walk into them and they roll away. */
  object "Coconut" { geometry: "sphere" position: [2.1, 3.1, 1.6] scale: 0.32 color: "#654321" @viewable @physics(mass: 1.5, restitution: 0.3) }
  object "Coconut2" { geometry: "sphere" position: [-3.7, 4.1, 0] scale: 0.32 color: "#654321" @viewable @physics(mass: 1.5, restitution: 0.3) }
  object "BeachBall" { geometry: "sphere" position: [0.6, 2.6, 2.2] scale: 0.55 color: "#e63946" @viewable @physics(mass: 0.3, restitution: 0.75) }

  object "Pole" { geometry: "cylinder" position: [-2, 1.15, 0.5] scale: [0.08, 2.3, 0.08] color: "#ffffff" }
  /* Click the umbrella to change its colour. */
  object "Umbrella" { geometry: "cone" position: [-2, 2.5, 0.5] scale: [2.6, 0.7, 2.6] color: "#ff6b6b"
    on_click() { this.color = this.color == "#ff6b6b" ? "#ffd166" : "#ff6b6b" }
  }
  object "ChairSeat" { geometry: "cube" position: [-2.2, 0.3, 1.3] scale: [0.8, 0.1, 1.6] color: "#4a90e2" }
  object "ChairBack" { geometry: "cube" position: [-2.2, 0.68, 0.5] rotation: [-25, 0, 0] scale: [0.8, 0.8, 0.1] color: "#4a90e2" }
  /* Crates to jump onto, and a low roof to crawl under. */
  object "Crate1" { geometry: "cube" position: [-0.9, 0.4, 3.2] scale: 0.8 color: "#b07d4a" }
  object "Crate2" { geometry: "cube" position: [-1.9, 0.8, 3] scale: [1, 1.6, 1] color: "#9a6a3c" }
  object "RoofLeft" { geometry: "cube" position: [3.3, 0.325, 3.4] scale: [0.2, 0.65, 1.2] color: "#7d8597" }
  object "RoofRight" { geometry: "cube" position: [4.9, 0.325, 3.4] scale: [0.2, 0.65, 1.2] color: "#7d8597" }
  object "Roof" { geometry: "cube" position: [4.1, 0.75, 3.4] scale: [2, 0.2, 1.2] color: "#5c677d" }
  portal "ToForest" { position: [2, 1.2, -2.5] destination: "Forest" label: "To the forest" }
  object "Shell" { geometry: "sphere" position: [1.6, 0.06, 3.4] scale: [0.3, 0.16, 0.3] color: "#ffd9d0" }
  spatial_group "Crab" {
    position: [2.2, 0, 4.7]
    rotation: [0, -30, 0]
    object "Back" { geometry: "sphere" position: [0, 0.12, 0] scale: [0.36, 0.16, 0.26] color: "#e4572e" }
    object "LeftEye" { geometry: "sphere" position: [-0.06, 0.23, 0.08] scale: 0.05 color: "#1d1d1f" }
    object "RightEye" { geometry: "sphere" position: [0.06, 0.23, 0.08] scale: 0.05 color: "#1d1d1f" }
    object "LeftClaw" { geometry: "sphere" position: [-0.2, 0.1, 0.16] scale: [0.12, 0.08, 0.14] color: "#c8431f" }
    object "RightClaw" { geometry: "sphere" position: [0.2, 0.1, 0.16] scale: [0.12, 0.08, 0.14] color: "#c8431f" }
    object "LeftLegs" { geometry: "cube" position: [-0.2, 0.04, -0.02] rotation: [0, 0, 25] scale: [0.14, 0.03, 0.2] color: "#c8431f" }
    object "RightLegs" { geometry: "cube" position: [0.2, 0.04, -0.02] rotation: [0, 0, -25] scale: [0.14, 0.03, 0.2] color: "#c8431f" }
  }
}

composition "Forest" {
  environment { skybox: "morning" ambient_light: 0.6 shadows: true fog: { color: "#c9d9c2", near: 14, far: 42 } }
  camera "perspective" { position: [4, 2.2, 10] look_at: [0, 1.4, -2] }
  object "Sun" { type: "directional_light" intensity: 1.5 color: "#fff1d0" position: [-7, 12, 5] }

  object "Ground" { geometry: "cube" position: [0, -0.25, 0] scale: [50, 0.5, 50] color: "#6b8e3f" }
  object "Path" { geometry: "cube" position: [0, 0.005, -1] scale: [1.6, 0.02, 15] color: "#a98a5c" }

  portal "ToBeach" { position: [0, 1.2, 7] rotation: [0, 180, 0] destination: "Beach" label: "To the beach" color: "#ffe9b0" }

  template "Trunk" { geometry: "cylinder" color: "#6b4423" }
  template "Pine" { geometry: "cone" color: "#2f6b3a" }
  object "Trunk1" using "Trunk" { position: [3, 1, 2] scale: [0.5, 2, 0.5] }
  object "Pine1" using "Pine" { position: [3, 3.2, 2] scale: [2.8, 3, 2.8] }
  object "Top1" using "Pine" { position: [3, 4.7, 2] scale: [2, 2.4, 2] }
  object "Trunk2" using "Trunk" { position: [-3.2, 1, 0.5] scale: [0.6, 2, 0.6] }
  object "Pine2" using "Pine" { position: [-3.2, 3.4, 0.5] scale: [3.2, 3.4, 3.2] }
  object "Top2" using "Pine" { position: [-3.2, 5.1, 0.5] scale: [2.2, 2.6, 2.2] }
  object "Trunk3" using "Trunk" { position: [3.6, 1, -4] scale: [0.6, 2, 0.6] }
  object "Pine3" using "Pine" { position: [3.6, 3.6, -4] scale: [3.4, 3.8, 3.4] color: "#3b7d47" }
  object "Trunk4" using "Trunk" { position: [-3.4, 1, -5] scale: [0.5, 2, 0.5] }
  object "Pine4" using "Pine" { position: [-3.4, 3.3, -5] scale: [2.8, 3.2, 2.8] color: "#3b7d47" }
  object "Trunk5" using "Trunk" { position: [-7, 1, -2] scale: [0.7, 2, 0.7] }
  object "Pine5" using "Pine" { position: [-7, 4, -2] scale: [4, 4.6, 4] }
  object "Trunk6" using "Trunk" { position: [7.5, 1, -1] scale: [0.7, 2, 0.7] }
  object "Pine6" using "Pine" { position: [7.5, 4, -1] scale: [4, 4.6, 4] }
  object "Trunk7" using "Trunk" { position: [1.4, 1, -11] scale: [0.7, 2, 0.7] }
  object "Pine7" using "Pine" { position: [1.4, 4, -11] scale: [4, 4.6, 4] color: "#28592f" }
  object "Trunk8" using "Trunk" { position: [-7, 1, -10] scale: [0.7, 2, 0.7] }
  object "Pine8" using "Pine" { position: [-7, 4, -10] scale: [4, 4.6, 4] color: "#28592f" }

  object "Trunk9" using "Trunk" { position: [-4, 1, 13] scale: [0.7, 2, 0.7] }
  object "Pine9" using "Pine" { position: [-4, 4, 13] scale: [4, 4.6, 4] color: "#3b7d47" }
  object "Trunk10" using "Trunk" { position: [3.5, 1, 14] scale: [0.7, 2, 0.7] }
  object "Pine10" using "Pine" { position: [3.5, 4, 14] scale: [4, 4.6, 4] }

  /* Click a mushroom and it lights up. */
  object "Stem1" { geometry: "cylinder" position: [1.5, 0.14, 1.6] scale: [0.12, 0.28, 0.12] color: "#f3ead8" }
  object "Mushroom1" { geometry: "sphere" position: [1.5, 0.32, 1.6] scale: [0.42, 0.26, 0.42] color: "#c8372d"
    on_click() { this.emissive = this.emissive == "#ff8a5c" ? "#000000" : "#ff8a5c" }
  }
  object "Stem2" { geometry: "cylinder" position: [-1.4, 0.18, -1.2] scale: [0.14, 0.36, 0.14] color: "#f3ead8" }
  object "Mushroom2" { geometry: "sphere" position: [-1.4, 0.42, -1.2] scale: [0.54, 0.32, 0.54] color: "#c8372d"
    on_click() { this.emissive = this.emissive == "#ff8a5c" ? "#000000" : "#ff8a5c" }
  }
  object "Log" { geometry: "cylinder" position: [-1.9, 0.25, 2.6] rotation: [0, 30, 90] scale: [0.5, 1.8, 0.5] color: "#7a5230" }

  /* These fall when you arrive. */
  object "Pinecone1" { geometry: "sphere" position: [1.9, 3, -0.6] scale: 0.26 color: "#8a5a34" @physics(mass: 0.4, restitution: 0.2) }
  object "Pinecone2" { geometry: "sphere" position: [-1.2, 3.4, 0.8] scale: 0.24 color: "#8a5a34" @physics(mass: 0.4, restitution: 0.2) }
  object "Boulder" { geometry: "sphere" position: [0.7, 0.45, -3.6] scale: 0.8 color: "#8d9490" @physics(mass: 12) }
}`;

export const BEACH_SCENE: unknown = {"type":"group","props":{},"id":"Beach","children":[
{"type":"Environment","props":{"background":true,"preset":"day","shadows":true},"children":[],"traits":{},"directives":[]},
{"type":"ambientLight","props":{"intensity":0.7},"children":[],"traits":{},"directives":[]},
{"type":"directionalLight","props":{"intensity":1.6,"position":[6,12,8],"castShadow":true},"id":"Sun","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0,-0.25,4],"scale":[40,0.5,16],"color":"#f4e4c1","hsType":"cube","args":[1,1,1]},"id":"Sand","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0,-0.985,-10.93],"rotation":[-6,0,0],"scale":[40,0.5,14],"color":"#ecd9b0","hsType":"cube","args":[1,1,1]},"id":"Shore","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0,-0.5,-31.5],"scale":[120,0.5,50],"color":"#1a86ad","materialProps":{"opacity":0.85,"transparent":true},"physics":false,"hsType":"cube","args":[1,1,1]},"id":"Sea","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0,-0.24,-6.3],"scale":[40,0.03,0.35],"color":"#ffffff","physics":false,"hsType":"cube","args":[1,1,1]},"id":"Foam","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[3.4,1.8,1],"scale":[0.36,3.6,0.36],"color":"#8b6914","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[3.4,3.7,1],"scale":[1.7,0.7,1.7],"color":"#228b22","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves10","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[4.2,3.45,1.2],"scale":[1.7,0.7,1.7],"color":"#228b22","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves11","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[2.6,3.45,1.1],"scale":[1.7,0.7,1.7],"color":"#228b22","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves12","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[3.5,3.45,1.8],"scale":[1.7,0.7,1.7],"color":"#228b22","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves13","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-5,2.3,-1],"scale":[0.36,4.6,0.36],"color":"#8b6914","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-5,4.7,-1],"scale":[1.7,0.7,1.7],"color":"#2e8b57","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves20","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-4.2,4.45,-0.8],"scale":[1.7,0.7,1.7],"color":"#2e8b57","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves21","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-5.8,4.45,-0.9],"scale":[1.7,0.7,1.7],"color":"#2e8b57","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves22","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-4.9,4.45,-0.2],"scale":[1.7,0.7,1.7],"color":"#2e8b57","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves23","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[6.6,2,4],"scale":[0.36,4,0.36],"color":"#8b6914","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk3","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[6.6,4.1,4],"scale":[1.7,0.7,1.7],"color":"#3cb371","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves30","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[7.4,3.85,4.2],"scale":[1.7,0.7,1.7],"color":"#3cb371","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves31","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[5.8,3.85,4.1],"scale":[1.7,0.7,1.7],"color":"#3cb371","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves32","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[6.7,3.85,4.8],"scale":[1.7,0.7,1.7],"color":"#3cb371","hsType":"sphere","args":[0.5,32,32]},"id":"Leaves33","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[2.1,3.1,1.6],"scale":[0.32,0.32,0.32],"color":"#654321","rigidBody":{"mass":1.5,"restitution":0.3,"type":"dynamic"},"collider":
{"type":"auto"},"viewable":{},"__unrecognizedTraits":["viewable"],"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Coconut","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-3.7,4.1,0],"scale":[0.32,0.32,0.32],"color":"#654321","rigidBody":{"mass":1.5,"restitution":0.3,"type":"dynamic"},"collider":
{"type":"auto"},"viewable":{},"__unrecognizedTraits":["viewable"],"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Coconut2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0.6,2.6,2.2],"scale":[0.55,0.55,0.55],"color":"#e63946","rigidBody":{"mass":0.3,"restitution":0.75,"type":"dynamic"},"collider":
{"type":"auto"},"viewable":{},"__unrecognizedTraits":["viewable"],"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"BeachBall","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-2,1.15,0.5],"scale":[0.08,2.3,0.08],"color":"#ffffff","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Pole","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-2,2.5,0.5],"scale":[2.6,0.7,2.6],"color":"#ff6b6b","on_click":
{"type":"EventHandler","parameters":[],"body":[]},"hsType":"cone","args":[0.5,0,1,4]},"id":"Umbrella","children":[],"traits":{},"directives":[],"whenThen":[{"on":"click","then":[{"of":"this","look":"color","to":{"ask":{"of":"this","look":"color","is":"#ff6b6b"},"yes":{"is":"#ffd166"},"no":{"is":"#ff6b6b"}}}]}]},
{"type":"mesh","props":{"position":[-2.2,0.3,1.3],"scale":[0.8,0.1,1.6],"color":"#4a90e2","hsType":"cube","args":[1,1,1]},"id":"ChairSeat","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-2.2,0.68,0.5],"rotation":[-25,0,0],"scale":[0.8,0.8,0.1],"color":"#4a90e2","hsType":"cube","args":[1,1,1]},"id":"ChairBack","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-0.9,0.4,3.2],"scale":[0.8,0.8,0.8],"color":"#b07d4a","hsType":"cube","args":[1,1,1]},"id":"Crate1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-1.9,0.8,3],"scale":[1,1.6,1],"color":"#9a6a3c","hsType":"cube","args":[1,1,1]},"id":"Crate2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[3.3,0.325,3.4],"scale":[0.2,0.65,1.2],"color":"#7d8597","hsType":"cube","args":[1,1,1]},"id":"RoofLeft","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[4.9,0.325,3.4],"scale":[0.2,0.65,1.2],"color":"#7d8597","hsType":"cube","args":[1,1,1]},"id":"RoofRight","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[4.1,0.75,3.4],"scale":[2,0.2,1.2],"color":"#5c677d","hsType":"cube","args":[1,1,1]},"id":"Roof","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[1.6,0.06,3.4],"scale":[0.3,0.16,0.3],"color":"#ffd9d0","hsType":"sphere","args":[0.5,32,32]},"id":"Shell","children":[],"traits":{},"directives":[]},
{"type":"group","props":{"position":[2.2,0,4.7],"rotation":[0,-30,0]},"id":"Crab","children":[
{"type":"mesh","props":{"position":[0,0.12,0],"scale":[0.36,0.16,0.26],"color":"#e4572e","hsType":"sphere","args":[0.5,32,32]},"id":"Back","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-0.06,0.23,0.08],"scale":[0.05,0.05,0.05],"color":"#1d1d1f","hsType":"sphere","args":[0.5,32,32]},"id":"LeftEye","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0.06,0.23,0.08],"scale":[0.05,0.05,0.05],"color":"#1d1d1f","hsType":"sphere","args":[0.5,32,32]},"id":"RightEye","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-0.2,0.1,0.16],"scale":[0.12,0.08,0.14],"color":"#c8431f","hsType":"sphere","args":[0.5,32,32]},"id":"LeftClaw","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0.2,0.1,0.16],"scale":[0.12,0.08,0.14],"color":"#c8431f","hsType":"sphere","args":[0.5,32,32]},"id":"RightClaw","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-0.2,0.04,-0.02],"rotation":[0,0,25],"scale":[0.14,0.03,0.2],"color":"#c8431f","hsType":"cube","args":[1,1,1]},"id":"LeftLegs","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0.2,0.04,-0.02],"rotation":[0,0,-25],"scale":[0.14,0.03,0.2],"color":"#c8431f","hsType":"cube","args":[1,1,1]},"id":"RightLegs","children":[],"traits":{},"directives":[]}],"traits":{},"directives":[]},
{"type":"Camera","props":{"position":[0.4,1.7,7],"lookAt":[1.4,1.2,-2],"cameraType":"perspective"},"id":"__camera","children":[],"traits":{},"directives":[]},
{"type":"group","id":"ToForest","props":{"position":[2,1.2,-2.5],"userData":{"door":{"to":"Forest","width":1.3,"bottom":-1.2,"top":1.05}}},"children":[
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[-0.725,-0.075,0],"scale":[0.15,2.25,0.2],"color":"#6b4f3a"},"children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[0.725,-0.075,0],"scale":[0.15,2.25,0.2],"color":"#6b4f3a"},"children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[0,1.125,0],"scale":[1.6,0.15,0.2],"color":"#6b4f3a"},"children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[0,-0.075,0],"scale":[1.3,2.25,0.02],"color":"#8fd3ff","materialProps":{"emissive":"#8fd3ff","emissiveIntensity":0.6,"opacity":0.6,"transparent":true},"physics":false,"castShadow":false,"receiveShadow":false},"children":[],"traits":{},"directives":[]},
{"type":"Text","props":{"text":"To the forest","position":[0,1.5,0.02],"rotation":[0,0,0],"fontSize":0.26,"color":"#ffffff","oneSided":true},"children":[],"traits":{},"directives":[]},
{"type":"Text","props":{"text":"To the forest","position":[0,1.5,-0.02],"rotation":[0,180,0],"fontSize":0.26,"color":"#ffffff","oneSided":true},"children":[],"traits":{},"directives":[]}],"traits":{},"directives":[]},
{"type":"World","id":"Forest","props":{},"children":[
{"type":"Environment","props":{"background":true,"preset":"morning","shadows":true},"children":[],"traits":{},"directives":[]},
{"type":"ambientLight","props":{"intensity":0.6},"children":[],"traits":{},"directives":[]},
{"type":"fog","props":{"attach":"fog","color":"#c9d9c2","near":14,"far":42},"children":[],"traits":{},"directives":[]},
{"type":"directionalLight","props":{"intensity":1.5,"color":"#fff1d0","position":[-7,12,5],"castShadow":true},"id":"Sun","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0,-0.25,0],"scale":[50,0.5,50],"color":"#6b8e3f","hsType":"cube","args":[1,1,1]},"id":"Ground","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0,0.005,-1],"scale":[1.6,0.02,15],"color":"#a98a5c","hsType":"cube","args":[1,1,1]},"id":"Path","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[3,1,2],"scale":[0.5,2,0.5],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[3,3.2,2],"scale":[2.8,3,2.8],"hsType":"cone","args":[0.5,0,1,4]},"id":"Pine1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[3,4.7,2],"scale":[2,2.4,2],"hsType":"cone","args":[0.5,0,1,4]},"id":"Top1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[-3.2,1,0.5],"scale":[0.6,2,0.6],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[-3.2,3.4,0.5],"scale":[3.2,3.4,3.2],"hsType":"cone","args":[0.5,0,1,4]},"id":"Pine2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[-3.2,5.1,0.5],"scale":[2.2,2.6,2.2],"hsType":"cone","args":[0.5,0,1,4]},"id":"Top2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[3.6,1,-4],"scale":[0.6,2,0.6],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk3","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[3.6,3.6,-4],"scale":[3.4,3.8,3.4],"color":"#3b7d47","hsType":"cone","args":[0.5,0,1,4]},"id":"Pine3","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[-3.4,1,-5],"scale":[0.5,2,0.5],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk4","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-3.4,3.3,-5],"scale":[2.8,3.2,2.8],"color":"#3b7d47","hsType":"cone","args":[0.5,0,1,4]},"id":"Pine4","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[-7,1,-2],"scale":[0.7,2,0.7],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk5","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[-7,4,-2],"scale":[4,4.6,4],"hsType":"cone","args":[0.5,0,1,4]},"id":"Pine5","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[7.5,1,-1],"scale":[0.7,2,0.7],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk6","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[7.5,4,-1],"scale":[4,4.6,4],"hsType":"cone","args":[0.5,0,1,4]},"id":"Pine6","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[1.4,1,-11],"scale":[0.7,2,0.7],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk7","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[1.4,4,-11],"scale":[4,4.6,4],"color":"#28592f","hsType":"cone","args":[0.5,0,1,4]},"id":"Pine7","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[-7,1,-10],"scale":[0.7,2,0.7],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk8","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-7,4,-10],"scale":[4,4.6,4],"color":"#28592f","hsType":"cone","args":[0.5,0,1,4]},"id":"Pine8","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[-4,1,13],"scale":[0.7,2,0.7],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk9","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-4,4,13],"scale":[4,4.6,4],"color":"#3b7d47","hsType":"cone","args":[0.5,0,1,4]},"id":"Pine9","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#6b4423","position":[3.5,1,14],"scale":[0.7,2,0.7],"hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Trunk10","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"color":"#2f6b3a","position":[3.5,4,14],"scale":[4,4.6,4],"hsType":"cone","args":[0.5,0,1,4]},"id":"Pine10","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[1.5,0.14,1.6],"scale":[0.12,0.28,0.12],"color":"#f3ead8","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Stem1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[1.5,0.32,1.6],"scale":[0.42,0.26,0.42],"color":"#c8372d","on_click":
{"type":"EventHandler","parameters":[],"body":[]},"hsType":"sphere","args":[0.5,32,32]},"id":"Mushroom1","children":[],"traits":{},"directives":[],"whenThen":[{"on":"click","then":[{"of":"this","look":"emissive","to":{"ask":{"of":"this","look":"emissive","is":"#ff8a5c"},"yes":{"is":"#000000"},"no":{"is":"#ff8a5c"}}}]}]},
{"type":"mesh","props":{"position":[-1.4,0.18,-1.2],"scale":[0.14,0.36,0.14],"color":"#f3ead8","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Stem2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-1.4,0.42,-1.2],"scale":[0.54,0.32,0.54],"color":"#c8372d","on_click":
{"type":"EventHandler","parameters":[],"body":[]},"hsType":"sphere","args":[0.5,32,32]},"id":"Mushroom2","children":[],"traits":{},"directives":[],"whenThen":[{"on":"click","then":[{"of":"this","look":"emissive","to":{"ask":{"of":"this","look":"emissive","is":"#ff8a5c"},"yes":{"is":"#000000"},"no":{"is":"#ff8a5c"}}}]}]},
{"type":"mesh","props":{"position":[-1.9,0.25,2.6],"rotation":[0,30,90],"scale":[0.5,1.8,0.5],"color":"#7a5230","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Log","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[1.9,3,-0.6],"scale":[0.26,0.26,0.26],"color":"#8a5a34","rigidBody":{"mass":0.4,"restitution":0.2,"type":"dynamic"},"collider":
{"type":"auto"},"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Pinecone1","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-1.2,3.4,0.8],"scale":[0.24,0.24,0.24],"color":"#8a5a34","rigidBody":{"mass":0.4,"restitution":0.2,"type":"dynamic"},"collider":
{"type":"auto"},"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Pinecone2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0.7,0.45,-3.6],"scale":[0.8,0.8,0.8],"color":"#8d9490","rigidBody":{"mass":12,"type":"dynamic"},"collider":
{"type":"auto"},"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Boulder","children":[],"traits":{},"directives":[]},
{"type":"Camera","props":{"position":[4,2.2,10],"lookAt":[0,1.4,-2],"cameraType":"perspective"},"id":"__camera","children":[],"traits":{},"directives":[]},
{"type":"group","id":"ToBeach","props":{"position":[0,1.2,7],"rotation":[0,180,0],"userData":{"door":{"to":"Beach","width":1.3,"bottom":-1.2,"top":1.05}}},"children":[
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[-0.725,-0.075,0],"scale":[0.15,2.25,0.2],"color":"#6b4f3a"},"children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[0.725,-0.075,0],"scale":[0.15,2.25,0.2],"color":"#6b4f3a"},"children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[0,1.125,0],"scale":[1.6,0.15,0.2],"color":"#6b4f3a"},"children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"hsType":"cube","args":[1,1,1],"position":[0,-0.075,0],"scale":[1.3,2.25,0.02],"color":"#ffe9b0","materialProps":{"emissive":"#ffe9b0","emissiveIntensity":0.6,"opacity":0.6,"transparent":true},"physics":false,"castShadow":false,"receiveShadow":false},"children":[],"traits":{},"directives":[]},
{"type":"Text","props":{"text":"To the beach","position":[0,1.5,0.02],"rotation":[0,0,0],"fontSize":0.26,"color":"#ffffff","oneSided":true},"children":[],"traits":{},"directives":[]},
{"type":"Text","props":{"text":"To the beach","position":[0,1.5,-0.02],"rotation":[0,180,0],"fontSize":0.26,"color":"#ffffff","oneSided":true},"children":[],"traits":{},"directives":[]}],"traits":{},"directives":[]}]}],"traits":{},"directives":[],"ways":[{"name":"Walk the beach","icon":"walk","body":{"control":"drive"},"view":{"kind":"first_person","also":["third_person"]},"moves":[{"name":"walk","label":"Walk","icon":"walk"},{"name":"run","label":"Run","icon":"run"},{"name":"jump","label":"Jump","icon":"jump"},{"name":"crouch","label":"Crouch","icon":"crouch"},{"name":"prone","label":"Lie down","icon":"prone"},{"name":"fly","label":"Fly","icon":"fly"},{"name":"interact","label":"Use","icon":"hand"}]},{"name":"Be the coconut","icon":"coconut","body":{"of":"Coconut","control":"ride"},"view":{"kind":"inside","also":["third_person"]},"moves":[]},{"name":"Look over it","icon":"over","body":null,"view":{"kind":"overview","also":["free"]},"moves":[]},{"name":"Be the crab","icon":"crab","body":{"of":"Crab","control":"drive"},"view":{"kind":"third_person","also":["first_person"]},"moves":[{"name":"walk","label":"Walk","icon":"walk"},{"name":"run","label":"Run","icon":"run"},{"name":"jump","label":"Jump","icon":"jump"}],"lockedUntil":{"how":"reach","what":"Shell"}}],"startWay":"Walk the beach"};
