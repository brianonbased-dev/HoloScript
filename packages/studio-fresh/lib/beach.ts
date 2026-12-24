/**
 * A ready-made world to walk in: a beach, made of shapes and colours only. No file, no address.
 * One press opens it as the visitor's own scene, standing in it, with no sign-in and no request.
 *
 * BEACH_SCENE is what readScene() makes of BEACH_CODE, kept here for the same reason as the
 * starter's (starterWorkspace.ts). test/beach.test.ts holds the two together: change the text, and
 * it prints the data to put here.
 */
export const BEACH_CODE = `composition "Beach" {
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
  object "Coconut" { geometry: "sphere" position: [2.1, 3.1, 1.6] scale: 0.32 color: "#654321" @physics(mass: 1.5, restitution: 0.3) }
  object "Coconut2" { geometry: "sphere" position: [-3.7, 4.1, 0] scale: 0.32 color: "#654321" @physics(mass: 1.5, restitution: 0.3) }
  object "BeachBall" { geometry: "sphere" position: [0.6, 2.6, 2.2] scale: 0.55 color: "#e63946" @physics(mass: 0.3, restitution: 0.75) }

  object "Pole" { geometry: "cylinder" position: [-2, 1.15, 0.5] scale: [0.08, 2.3, 0.08] color: "#ffffff" }
  /* Click the umbrella to change its colour. */
  object "Umbrella" { geometry: "cone" position: [-2, 2.5, 0.5] scale: [2.6, 0.7, 2.6] color: "#ff6b6b"
    on_click() { this.color = this.color == "#ff6b6b" ? "#ffd166" : "#ff6b6b" }
  }
  object "ChairSeat" { geometry: "cube" position: [-2.2, 0.3, 1.3] scale: [0.8, 0.1, 1.6] color: "#4a90e2" }
  object "ChairBack" { geometry: "cube" position: [-2.2, 0.68, 0.5] rotation: [-25, 0, 0] scale: [0.8, 0.8, 0.1] color: "#4a90e2" }
  object "Shell" { geometry: "sphere" position: [1.6, 0.06, 3.4] scale: [0.3, 0.16, 0.3] color: "#ffd9d0" }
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
{"type":"auto"},"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Coconut","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-3.7,4.1,0],"scale":[0.32,0.32,0.32],"color":"#654321","rigidBody":{"mass":1.5,"restitution":0.3,"type":"dynamic"},"collider":
{"type":"auto"},"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"Coconut2","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[0.6,2.6,2.2],"scale":[0.55,0.55,0.55],"color":"#e63946","rigidBody":{"mass":0.3,"restitution":0.75,"type":"dynamic"},"collider":
{"type":"auto"},"materialProps":{"roughness":0.5},"hsType":"sphere","args":[0.5,32,32]},"id":"BeachBall","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-2,1.15,0.5],"scale":[0.08,2.3,0.08],"color":"#ffffff","hsType":"cylinder","args":[0.5,0.5,1,32]},"id":"Pole","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-2,2.5,0.5],"scale":[2.6,0.7,2.6],"color":"#ff6b6b","on_click":
{"type":"EventHandler","parameters":[],"body":[]},"hsType":"cone","args":[0.5,0,1,4]},"id":"Umbrella","children":[],"traits":{},"directives":[],"whenThen":[{"on":"click","then":[{"of":"this","look":"color","to":{"ask":{"of":"this","look":"color","is":"#ff6b6b"},"yes":{"is":"#ffd166"},"no":{"is":"#ff6b6b"}}}]}]},
{"type":"mesh","props":{"position":[-2.2,0.3,1.3],"scale":[0.8,0.1,1.6],"color":"#4a90e2","hsType":"cube","args":[1,1,1]},"id":"ChairSeat","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[-2.2,0.68,0.5],"rotation":[-25,0,0],"scale":[0.8,0.8,0.1],"color":"#4a90e2","hsType":"cube","args":[1,1,1]},"id":"ChairBack","children":[],"traits":{},"directives":[]},
{"type":"mesh","props":{"position":[1.6,0.06,3.4],"scale":[0.3,0.16,0.3],"color":"#ffd9d0","hsType":"sphere","args":[0.5,32,32]},"id":"Shell","children":[],"traits":{},"directives":[]},
{"type":"Camera","props":{"position":[0.4,1.7,7],"lookAt":[1.4,1.2,-2],"cameraType":"perspective"},"id":"__camera","children":[],"traits":{},"directives":[]}],"traits":{},"directives":[]};
