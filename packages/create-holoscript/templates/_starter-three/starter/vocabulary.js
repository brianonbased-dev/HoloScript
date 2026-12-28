/**
 * What this starter actually runs.
 * ─────────────────────────────────
 * HoloScript has thousands of traits. This small starter renders a handful of
 * them in the browser with Three.js. Everything listed here works on screen;
 * anything not listed is refused by `npm run validate` (and by the dev server)
 * instead of being silently ignored. One list, read by both the checker
 * (starter/check.js) and the renderer (main.js), so they cannot drift apart.
 *
 * To teach the starter something new: add it here AND implement it in main.js.
 * The renderer refuses to start if a listed trait has no behaviour.
 */

/** Traits the renderer implements, with the parameters it reads. */
export const STARTER_TRAITS = {
  grabbable: {
    does: 'you can drag it with the mouse or a finger',
    params: {},
  },
  throwable: {
    does: 'let go while moving and it keeps that speed (up to 15 m/s)',
    params: {},
    requires: ['grabbable'],
  },
  physics: {
    does: 'falls under gravity (9.81 m/s²) and bounces off solid things',
    params: {
      mass: { type: 'number', above: 0, unit: 'kg', default: 1 },
      restitution: { type: 'number', min: 0, max: 1, default: 0.5 },
      friction: { type: 'number', min: 0, max: 1, default: 0.5 },
      gravity: { type: 'boolean', default: true },
    },
    requires: ['collidable'],
  },
  collidable: {
    does: 'is solid: moving objects bump into it',
    params: {},
  },
  glowing: {
    does: 'glows in a color',
    params: {
      intensity: { type: 'number', min: 0, default: 1 },
      color: { type: 'color', default: "the object's own color" },
    },
  },
  clickable: {
    does: 'runs the on_click handler in the logic block when clicked',
    params: {},
  },
  hoverable: {
    does: 'lights up while the pointer is over it',
    params: {
      highlight_color: { type: 'color', default: '#ffffff' },
    },
  },
};

/** Traits that toggle_trait can switch on and off at run time. */
export const TOGGLEABLE_TRAITS = ['glowing', 'hoverable'];

/** Object kinds and the properties each kind reads. */
export const LIGHT_AND_TEXT_TYPES = {
  ambient_light: ['type', 'color', 'intensity'],
  directional_light: ['type', 'color', 'intensity', 'position'],
  text: ['type', 'content', 'color', 'position', 'scale'],
};

export const GEOMETRIES = ['plane', 'cube', 'sphere', 'cylinder', 'torus', 'cone'];

export const GEOMETRY_PROPERTIES = ['geometry', 'position', 'rotation', 'scale', 'color'];

/** Property value rules (for every kind that reads the property). */
export const PROPERTY_RULES = {
  type: { type: 'enum', values: Object.keys(LIGHT_AND_TEXT_TYPES) },
  geometry: { type: 'enum', values: GEOMETRIES },
  position: { type: 'vec3' },
  rotation: { type: 'vec3', unit: 'degrees' },
  scale: { type: 'scale' },
  color: { type: 'color' },
  intensity: { type: 'number', min: 0 },
  content: { type: 'string' },
};

/** Events the logic block can handle. */
export const STARTER_EVENTS = {
  on_click: { needsTrait: 'clickable', does: 'a @clickable object was clicked' },
  on_grab: { needsTrait: 'grabbable', does: 'a @grabbable object was picked up' },
};

/** Functions a handler can call. */
export const STARTER_FUNCTIONS = {
  toggle_trait: {
    usage: 'toggle_trait("ObjectName", "glowing")  or  toggle_trait(event.target, "glowing")',
    does: 'switches a trait on or off (glowing or hoverable)',
  },
  spawn: {
    usage: 'spawn("ObjectName", [x, y, z])',
    does: 'adds a copy of an object at a position; copies answer to the original name',
  },
};

/** Physics constants the renderer uses (also read by the tests). */
export const STARTER_PHYSICS = {
  gravity: 9.81,
  maxThrowSpeed: 15,
  maxSpawnedCopies: 30,
  removeBelowY: -50,
};
