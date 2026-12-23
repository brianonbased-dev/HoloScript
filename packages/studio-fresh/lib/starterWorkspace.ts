/**
 * The ready-made workspace every new person starts in (Joseph's ruling, 2026-12-22). Studio's own
 * scene, made of shapes and colours only: no file, no address, nothing about the visitor.
 *
 * STARTER_SCENE is what readScene() makes of STARTER_CODE, kept here so the page can draw it at
 * once, without the reader or a request. test/starter.test.ts holds the two together: change the
 * text, and it prints the data to put here.
 */
export const STARTER_CODE = `composition "Starter workspace" {
  object "Floor" {
    geometry: "box"
    position: [0, -0.05, 0]
    scale: [6, 0.1, 5]
    color: "#d8c3a0"
  }
  object "Wall" {
    geometry: "box"
    position: [0, 1.5, -2.5]
    scale: [6, 3, 0.1]
    color: "#f3efe6"
  }
  object "Rug" {
    geometry: "cylinder"
    position: [0, 0.01, 0.3]
    scale: [2.6, 0.02, 2.6]
    color: "#5b7fa6"
  }
  object "Table" {
    geometry: "box"
    position: [0, 0.4, 0]
    scale: [1.8, 0.8, 0.9]
    color: "#8a5a35"
  }
  /* Click the lamp to turn it on, and again to turn it off. */
  object "Lamp" {
    geometry: "sphere"
    position: [-0.5, 1.05, 0]
    scale: 0.5
    color: "#ffe9b0"
    emissive: "#000000"
    on_click() { this.emissive = this.emissive == "#000000" ? "#ffcc55" : "#000000" }
  }
  object "Ball" {
    geometry: "sphere"
    position: [0.5, 1, 0]
    scale: 0.4
    color: "#cc3333"
  }
}`;

export const STARTER_SCENE: unknown = {
 "type": "group",
 "props": {},
 "id": "Starter workspace",
 "children": [
  {
   "type": "ambientLight",
   "props": {
    "intensity": 0.4,
    "color": "#ffffff"
   },
   "children": [],
   "traits": {},
   "directives": []
  },
  {
   "type": "directionalLight",
   "props": {
    "intensity": 1,
    "position": [
     5,
     10,
     5
    ],
    "castShadow": true,
    "shadow-mapSize": [
     2048,
     2048
    ],
    "color": "#ffffff"
   },
   "children": [],
   "traits": {},
   "directives": []
  },
  {
   "type": "mesh",
   "props": {
    "position": [
     0,
     -0.05,
     0
    ],
    "scale": [
     6,
     0.1,
     5
    ],
    "color": "#d8c3a0",
    "hsType": "box",
    "args": [
     1,
     1,
     1
    ]
   },
   "id": "Floor",
   "children": [],
   "traits": {},
   "directives": []
  },
  {
   "type": "mesh",
   "props": {
    "position": [
     0,
     1.5,
     -2.5
    ],
    "scale": [
     6,
     3,
     0.1
    ],
    "color": "#f3efe6",
    "hsType": "box",
    "args": [
     1,
     1,
     1
    ]
   },
   "id": "Wall",
   "children": [],
   "traits": {},
   "directives": []
  },
  {
   "type": "mesh",
   "props": {
    "position": [
     0,
     0.01,
     0.3
    ],
    "scale": [
     2.6,
     0.02,
     2.6
    ],
    "color": "#5b7fa6",
    "hsType": "cylinder",
    "args": [
     0.5,
     0.5,
     1,
     32
    ]
   },
   "id": "Rug",
   "children": [],
   "traits": {},
   "directives": []
  },
  {
   "type": "mesh",
   "props": {
    "position": [
     0,
     0.4,
     0
    ],
    "scale": [
     1.8,
     0.8,
     0.9
    ],
    "color": "#8a5a35",
    "hsType": "box",
    "args": [
     1,
     1,
     1
    ]
   },
   "id": "Table",
   "children": [],
   "traits": {},
   "directives": []
  },
  {
   "type": "mesh",
   "props": {
    "position": [
     -0.5,
     1.05,
     0
    ],
    "scale": [
     0.5,
     0.5,
     0.5
    ],
    "color": "#ffe9b0",
    "materialProps": {
     "emissive": "#000000"
    },
    "on_click": {
     "type": "EventHandler",
     "parameters": [],
     "body": []
    },
    "hsType": "sphere",
    "args": [
     0.5,
     32,
     32
    ]
   },
   "id": "Lamp",
   "children": [],
   "traits": {},
   "directives": [],
   "whenThen": [
    {
     "on": "click",
     "then": [
      {
       "of": "this",
       "look": "emissive",
       "to": {
        "ask": {
         "of": "this",
         "look": "emissive",
         "is": "#000000"
        },
        "yes": {
         "is": "#ffcc55"
        },
        "no": {
         "is": "#000000"
        }
       }
      }
     ]
    }
   ]
  },
  {
   "type": "mesh",
   "props": {
    "position": [
     0.5,
     1,
     0
    ],
    "scale": [
     0.4,
     0.4,
     0.4
    ],
    "color": "#cc3333",
    "hsType": "sphere",
    "args": [
     0.5,
     32,
     32
    ]
   },
   "id": "Ball",
   "children": [],
   "traits": {},
   "directives": []
  }
 ],
 "traits": {},
 "directives": []
};
