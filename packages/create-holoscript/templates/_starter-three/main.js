/**
 * HoloScript starter renderer
 * ───────────────────────────
 * The Vite plugin (vite.config.js) parses src/scene.holo with @holoscript/core,
 * checks it (starter/check.js) and injects the result as
 * `window.__HOLOSCRIPT_SCENE__`. This file draws it with Three.js and makes
 * every trait in starter/vocabulary.js really work:
 *
 *   @hoverable   lights up under the pointer        @clickable  runs on_click
 *   @grabbable   drag with the mouse or a finger    @throwable  fly on release
 *   @glowing     glows                              @physics + @collidable
 *                                                   gravity, bounces, collisions
 *
 * If the scene has problems, the page lists them instead of drawing something
 * that only looks right. In VR (the "Enter VR" button) you can look around;
 * clicking and grabbing use the mouse or touch.
 *
 * Curious what is going on? Open the browser console and type
 * __holoscript.objects() to see every object, its position and its traits.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STARTER_TRAITS, STARTER_PHYSICS } from './starter/vocabulary.js';
import { createWorld, shapeFor } from './starter/physics.js';
import { runHandler } from './starter/logic.js';

const payload = window.__HOLOSCRIPT_SCENE__ ?? {
  ok: false,
  errors: [{ message: 'No scene was loaded. Start the page with `npm run dev`.' }],
  warnings: [],
};
for (const w of payload.warnings ?? []) {
  console.warn(`[holoscript] ${w.line ? `line ${w.line}: ` : ''}${w.message}`);
}

const loading = document.getElementById('loading');
if (!payload.ok) {
  showProblems(payload.errors ?? []);
  loading?.classList.add('hidden');
  throw new Error('[holoscript] src/scene.holo has problems; see the list on the page.');
}
const scene = payload.scene;

// ─── Where each trait is implemented (the page refuses to start if one is missing) ──
const BEHAVIOURS = {
  grabbable: 'pointer drag: onPointerDown / onPointerMove / onPointerUp',
  throwable: 'release speed: releaseVelocity()',
  physics: 'moving body: addToWorld()',
  collidable: 'solid body: addToWorld()',
  glowing: 'emissive material: paint()',
  clickable: 'on_click: onPointerUp()',
  hoverable: 'highlight: setHovered() and paint()',
};
for (const name of Object.keys(STARTER_TRAITS)) {
  if (!(name in BEHAVIOURS)) {
    throw new Error(
      `[holoscript] @${name} is listed in starter/vocabulary.js but main.js has no code for it.`
    );
  }
}

// ─── Renderer / camera / scene ────────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);

const threeScene = new THREE.Scene();
threeScene.background = new THREE.Color('#0a0a0f');

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 1.6, 3);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.2, -3);
controls.enableDamping = true;
controls.update();

const world = createWorld({ gravity: STARTER_PHYSICS.gravity });

// ─── Helpers ──────────────────────────────────────────────
const toRad = (deg) => (deg * Math.PI) / 180;

function asTriple(v, fallback) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'number') return [v, v, v];
  return fallback;
}

function makeGeometry(kind) {
  switch (kind) {
    case 'plane':
      return new THREE.PlaneGeometry(1, 1);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 32, 16);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'torus':
      return new THREE.TorusGeometry(0.5, 0.2, 16, 48);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 32);
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

function makeText(props) {
  // Lightweight label: render the string to a canvas texture on a sprite.
  const text = props.content ?? '';
  const pad = 24;
  const font = 48;
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `${font}px Inter, system-ui, sans-serif`;
  const w = Math.ceil(measure.measureText(text).width) + pad * 2;
  const h = font + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.font = `${font}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = props.color ?? '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, h / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  const s = (typeof props.scale === 'number' ? props.scale : 1) * 2;
  sprite.scale.set((w / h) * s, s, 1);
  return sprite;
}

// ─── Objects ──────────────────────────────────────────────
/** Every shape on screen: { id, name, decl, mesh, traits: Map, hasBody, copy } */
const instances = [];
const byMesh = new Map();
let hovered = null;
// The object just clicked keeps its hover light off until the pointer leaves it,
// so the click's result (e.g. glow switched off) shows at once.
let resting = null;
let copies = 0;
// Sight checks (see __holoscript below) can hold the simulation still while they
// photograph it, and look at an object with one trait switched off.
let paused = false;

function addInstance(decl, { id = decl.name, position, copy = false } = {}) {
  const props = decl.props;
  const traits = new Map(Object.entries(decl.traits).map(([k, v]) => [k, { ...v }]));
  let node;
  if (props.type === 'ambient_light') {
    node = new THREE.AmbientLight(props.color ?? '#ffffff', props.intensity ?? 0.5);
  } else if (props.type === 'directional_light') {
    node = new THREE.DirectionalLight(props.color ?? '#ffffff', props.intensity ?? 1);
  } else if (props.type === 'text') {
    node = makeText(props);
  } else {
    node = new THREE.Mesh(
      makeGeometry(props.geometry),
      new THREE.MeshStandardMaterial({
        color: props.color ?? '#cccccc',
        roughness: 0.6,
        metalness: 0.1,
      })
    );
  }

  const [px, py, pz] = position ?? asTriple(props.position, [0, 0, 0]);
  node.position.set(px, py, pz);
  if (props.rotation) {
    const [rx, ry, rz] = asTriple(props.rotation, [0, 0, 0]);
    node.rotation.set(toRad(rx), toRad(ry), toRad(rz));
  }
  // Lights and sprites size themselves; only meshes take the scene scale.
  if (props.scale !== undefined && node.isMesh) {
    const [sx, sy, sz] = asTriple(props.scale, [1, 1, 1]);
    node.scale.set(sx, sy, sz);
  }
  node.name = id;
  threeScene.add(node);

  if (!node.isMesh) return null;
  const inst = { id, name: decl.name, decl, mesh: node, traits, hasBody: false, copy };
  instances.push(inst);
  byMesh.set(node, inst);
  addToWorld(inst, [px, py, pz]);
  paint(inst);
  return inst;
}

function addToWorld(inst, position) {
  if (!inst.traits.has('collidable')) return;
  const props = inst.decl.props;
  const physics = inst.traits.get('physics');
  const params = STARTER_TRAITS.physics.params;
  world.addBody({
    id: inst.id,
    shape: shapeFor(
      props.geometry,
      asTriple(props.scale, [1, 1, 1]),
      asTriple(props.rotation, [0, 0, 0])
    ),
    position,
    mass: physics ? (physics.mass ?? params.mass.default) : undefined,
    restitution: physics?.restitution ?? params.restitution.default,
    friction: physics?.friction ?? params.friction.default,
    useGravity: physics?.gravity ?? params.gravity.default,
  });
  inst.hasBody = true;
}

/** Glow and hover highlight both use the material's emissive color. */
function paint(inst) {
  const m = inst.mesh.material;
  const glow = inst.peekOff === 'glowing' ? null : inst.traits.get('glowing');
  const hover = inst.traits.get('hoverable');
  if (hover && hovered === inst) {
    m.emissive.set(
      hover.highlight_color ?? STARTER_TRAITS.hoverable.params.highlight_color.default
    );
    m.emissiveIntensity = 0.6;
  } else if (glow) {
    m.emissive.set(glow.color ?? inst.decl.props.color ?? '#ffffff');
    m.emissiveIntensity = Number(glow.intensity ?? STARTER_TRAITS.glowing.params.intensity.default);
  } else {
    m.emissive.set('#000000');
    m.emissiveIntensity = 0;
  }
}

function removeInstance(inst) {
  threeScene.remove(inst.mesh);
  inst.mesh.geometry.dispose();
  inst.mesh.material.dispose();
  byMesh.delete(inst.mesh);
  instances.splice(instances.indexOf(inst), 1);
  if (inst.hasBody) world.removeBody(inst.id);
  if (hovered === inst) hovered = null;
  if (resting === inst) resting = null;
  if (drag && drag.inst === inst) endDrag(null);
}

for (const decl of scene.objects) addInstance(decl);

// Ensure there's always at least some light so the scene is never pitch black.
if (
  !scene.objects.some(
    (o) => o.props.type === 'ambient_light' || o.props.type === 'directional_light'
  )
) {
  threeScene.add(new THREE.HemisphereLight('#ffffff', '#444466', 1));
}

// ─── Logic: the functions handlers can call ───────────────
const api = {
  toggle_trait(target, trait) {
    const inst = typeof target === 'string' ? instances.find((i) => i.id === target) : target;
    if (!inst) return;
    if (inst.traits.has(trait)) inst.traits.delete(trait);
    else inst.traits.set(trait, { ...(inst.decl.traits[trait] ?? {}) });
    paint(inst);
  },
  spawn(name, position) {
    const decl = scene.objects.find((o) => o.name === name);
    if (!decl) return;
    const own = instances.filter((i) => i.copy);
    if (own.length >= STARTER_PHYSICS.maxSpawnedCopies) removeInstance(own[0]);
    copies += 1;
    addInstance(decl, { id: `${name}#${copies}`, position, copy: true });
  },
};

function fire(event, inst) {
  try {
    runHandler(scene.handlers[event], { target: inst }, api);
  } catch (err) {
    console.error(`[holoscript] ${event} failed:`, err);
  }
}

// ─── Pointer: hover, click, grab, throw ───────────────────
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let drag = null; // { inst, plane, offset, target, history }
let down = null; // { inst, x, y }

function pick(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(
    instances.map((i) => i.mesh),
    false
  );
  for (const hit of hits) {
    const inst = byMesh.get(hit.object);
    if (inst) return { inst, point: hit.point };
  }
  return null;
}

function setHovered(inst) {
  if (hovered === inst) return;
  const old = hovered;
  hovered = inst;
  if (old) paint(old);
  if (inst) paint(inst);
}

function interactive(inst) {
  return inst && (inst.traits.has('clickable') || inst.traits.has('grabbable'));
}

function onPointerDown(event) {
  const hit = pick(event);
  down = hit ? { inst: hit.inst, x: event.clientX, y: event.clientY } : null;
  if (!hit || !hit.inst.traits.has('grabbable')) return;
  const inst = hit.inst;
  controls.enabled = false;
  const normal = camera.getWorldDirection(new THREE.Vector3()).negate();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
  drag = {
    inst,
    plane,
    offset: inst.mesh.position.clone().sub(hit.point),
    target: inst.mesh.position.clone(),
    history: [{ t: performance.now(), p: inst.mesh.position.clone() }],
  };
  renderer.domElement.setPointerCapture?.(event.pointerId);
  fire('on_grab', inst);
}

function onPointerMove(event) {
  if (drag) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointer, camera);
    const point = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(drag.plane, point)) {
      drag.target.copy(point.add(drag.offset));
      drag.target.y = Math.max(drag.target.y, 0.05);
    }
    return;
  }
  const hit = pick(event);
  const over = hit && hit.inst.traits.has('hoverable') ? hit.inst : null;
  if (resting && over !== resting) resting = null;
  setHovered(over === resting ? null : over);
  renderer.domElement.style.cursor = hit && interactive(hit.inst) ? 'pointer' : '';
}

/** Throw speed: how far the object moved over the last 0.1 s, capped. */
function releaseVelocity() {
  if (!drag || !drag.inst.traits.has('throwable')) return [0, 0, 0];
  const now = performance.now();
  const recent = drag.history.filter((h) => now - h.t <= 100);
  if (recent.length < 2) return [0, 0, 0];
  const first = recent[0];
  const last = recent[recent.length - 1];
  const dt = (last.t - first.t) / 1000;
  if (dt <= 0) return [0, 0, 0];
  const v = last.p.clone().sub(first.p).divideScalar(dt);
  if (v.length() > STARTER_PHYSICS.maxThrowSpeed) v.setLength(STARTER_PHYSICS.maxThrowSpeed);
  return [v.x, v.y, v.z];
}

function endDrag(velocity) {
  if (!drag) return;
  if (drag.inst.hasBody) world.release(drag.inst.id, velocity ?? [0, 0, 0]);
  drag = null;
  controls.enabled = true;
}

function onPointerUp(event) {
  if (drag) endDrag(releaseVelocity());
  if (down && down.inst.traits.has('clickable')) {
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    const hit = pick(event);
    if (moved < 6 && hit && hit.inst === down.inst) {
      resting = down.inst;
      setHovered(null);
      fire('on_click', down.inst);
    }
  }
  down = null;
}

renderer.domElement.addEventListener('pointerdown', onPointerDown);
renderer.domElement.addEventListener('pointermove', onPointerMove);
renderer.domElement.addEventListener('pointerup', onPointerUp);
renderer.domElement.addEventListener('pointercancel', () => endDrag(null));

// ─── VR button (only when the device actually supports immersive-vr) ──
const xrButton = document.getElementById('xr-button');
if (xrButton && navigator.xr?.isSessionSupported) {
  navigator.xr.isSessionSupported('immersive-vr').then((supported) => {
    if (!supported) return;
    xrButton.classList.remove('hidden');
    xrButton.addEventListener('click', async () => {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor'],
      });
      renderer.xr.setSession(session);
    });
  });
}

// ─── Render loop ──────────────────────────────────────────
const fpsEl = document.getElementById('fps');
let frames = 0;
let fpsClock = performance.now();
const clock = new THREE.Clock();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);

  if (drag) {
    if (drag.inst.hasBody) world.hold(drag.inst.id, drag.target.toArray(), dt);
    else drag.inst.mesh.position.copy(drag.target);
    drag.history.push({ t: performance.now(), p: drag.target.clone() });
    if (drag.history.length > 30) drag.history.shift();
  }

  if (!paused) world.step(dt);
  for (const inst of [...instances]) {
    if (!inst.hasBody) continue;
    const p = world.positionOf(inst.id);
    inst.mesh.position.set(p[0], p[1], p[2]);
    if (p[1] < STARTER_PHYSICS.removeBelowY) removeInstance(inst);
  }

  controls.update();
  renderer.render(threeScene, camera);

  if (loading && !loading.classList.contains('hidden')) loading.classList.add('hidden');
  frames += 1;
  const now = performance.now();
  if (fpsEl && now - fpsClock >= 500) {
    fpsEl.textContent = `${Math.round((frames * 1000) / (now - fpsClock))} fps`;
    frames = 0;
    fpsClock = now;
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/** Where the simulation says an object is (its drawn position is a copy of this). */
function recordPositionOf(inst) {
  return inst.hasBody ? world.positionOf(inst.id) : inst.mesh.position.toArray();
}

/**
 * Points on an object's surface, placed where the simulation's record puts it
 * (shape, rotation and scale from the scene; position from the record, not from
 * the drawn mesh). For each point facing the camera and on screen, a ray from
 * the camera says what is drawn there:
 *   visible   — this object, at the depth the record predicts
 *   hidden    — something else is in front of it (`by` names it)
 *   displaced — this object, but not at the depth the record predicts
 *   missing   — nothing is drawn where the record says this object's surface is
 * Only the picture can confirm a visible point; the sight check reads its pixel.
 */
function surfaceLook(inst, max) {
  const props = inst.decl.props;
  const [rx, ry, rz] = asTriple(props.rotation, [0, 0, 0]);
  const record = recordPositionOf(inst);
  const transform = new THREE.Matrix4().compose(
    new THREE.Vector3(record[0], record[1], record[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(toRad(rx), toRad(ry), toRad(rz))),
    new THREE.Vector3(...asTriple(props.scale, [1, 1, 1]))
  );
  const geometry = makeGeometry(props.geometry);
  const pos = geometry.attributes.position;
  const index = geometry.index;
  const triangles = (index ? index.count : pos.count) / 3;
  // Many triangles: a few points on every stride-th one. Few (a plane has two):
  // a grid of points across each, so a large flat object still gets enough.
  const stride = Math.max(1, Math.ceil((triangles * 4) / max));
  const grid = Math.max(2, Math.floor(Math.sqrt(max / triangles)));
  const across = (a, b, c) => {
    if (stride > 1 || grid <= 2) {
      const centre = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);
      return [
        centre,
        centre.clone().lerp(a, 0.5),
        centre.clone().lerp(b, 0.5),
        centre.clone().lerp(c, 0.5),
      ];
    }
    const points = [];
    for (let i = 0; i < grid; i += 1) {
      for (let j = 0; i + j < grid; j += 1) {
        // Centres of the grid's small triangles, both orientations.
        for (const [u, v] of [
          [(i + 1 / 3) / grid, (j + 1 / 3) / grid],
          ...(i + j < grid - 1 ? [[(i + 2 / 3) / grid, (j + 2 / 3) / grid]] : []),
        ]) {
          points.push(
            new THREE.Vector3()
              .addScaledVector(a, 1 - u - v)
              .addScaledVector(b, u)
              .addScaledVector(c, v)
          );
        }
      }
    }
    return points;
  };
  const vertex = (k) => {
    const i = index ? index.getX(k) : k;
    return new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(transform);
  };
  const meshes = instances.map((i) => i.mesh);
  const rect = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  const samples = [];
  for (let t = 0; t < triangles; t += stride) {
    const a = vertex(t * 3);
    const b = vertex(t * 3 + 1);
    const c = vertex(t * 3 + 2);
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (normal.lengthSq() === 0) continue;
    normal.normalize();
    for (const point of across(a, b, c)) {
      const toCamera = new THREE.Vector3().subVectors(camera.position, point);
      if (toCamera.dot(normal) <= 0) continue; // faces away
      const ndc = point.clone().project(camera);
      if (Math.abs(ndc.x) > 0.98 || Math.abs(ndc.y) > 0.98 || ndc.z > 1) continue; // off screen
      const distance = toCamera.length();
      ray.set(camera.position, toCamera.clone().negate().divideScalar(distance));
      ray.far = distance + 1;
      const hit = ray.intersectObjects(meshes, false)[0];
      const eps = Math.max(0.01, distance * 0.004);
      let state = 'missing';
      let by;
      if (hit && hit.object === inst.mesh && Math.abs(hit.distance - distance) <= eps) {
        state = 'visible';
      } else if (hit && hit.object === inst.mesh) {
        state = 'displaced';
      } else if (hit && hit.distance < distance - eps) {
        state = 'hidden';
        by = byMesh.get(hit.object)?.id;
      }
      samples.push({
        x: rect.left + ((ndc.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - ndc.y) / 2) * rect.height,
        state,
        ...(by ? { by } : {}),
      });
    }
  }
  geometry.dispose();
  return { record: record.map((n) => Math.round(n * 1000) / 1000), samples };
}

// ─── Console helper: __holoscript.objects() ───────────────
window.__holoscript = {
  scene,
  objects: () =>
    instances.map((i) => ({
      id: i.id,
      name: i.name,
      position: i.mesh.position.toArray().map((n) => Math.round(n * 1000) / 1000),
      traits: [...i.traits.keys()],
    })),
  /** For sight checks: the record and surface points of one object (see surfaceLook). */
  lookAt(id, max = 64) {
    const inst = instances.find((i) => i.id === id);
    if (!inst) return null;
    return {
      id: inst.id,
      name: inst.name,
      traits: [...inst.traits.keys()],
      ...surfaceLook(inst, max),
    };
  },
  /** For sight checks: hold the simulation still (rendering continues) or let it run. */
  pause(on) {
    paused = Boolean(on);
  },
  /** For sight checks: draw an object as if one trait were off, without changing its record. */
  peek(id, trait, off) {
    const inst = instances.find((i) => i.id === id);
    if (!inst) return false;
    inst.peekOff = off ? trait : null;
    paint(inst);
    return true;
  },
  /** For sight checks: leave an object out of the picture (its record is untouched). */
  hide(id, on) {
    const inst = instances.find((i) => i.id === id);
    if (!inst) return false;
    if (on && !inst.hiddenFor) {
      inst.hiddenFor = { was: inst.mesh.visible };
      inst.mesh.visible = false;
    } else if (!on && inst.hiddenFor) {
      inst.mesh.visible = inst.hiddenFor.was;
      inst.hiddenFor = null;
    }
    return true;
  },
  /** Where an object appears on screen, in CSS pixels (handy for automated checks). */
  screenPosition(id) {
    const inst = instances.find((i) => i.id === id);
    if (!inst) return null;
    const v = inst.mesh.position.clone().project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
    };
  },
};

// ─── Problems overlay ─────────────────────────────────────
function showProblems(problems) {
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText =
    'position:fixed;inset:0;overflow:auto;padding:32px;background:#140a0a;color:#ffd7d7;' +
    'font:15px/1.5 Inter,system-ui,sans-serif;z-index:200';
  const title = document.createElement('h1');
  title.textContent = 'This scene has problems, so it is not shown';
  title.style.cssText = 'font-size:20px;margin-bottom:8px;color:#ff8a8a';
  const hint = document.createElement('p');
  hint.textContent = 'Fix these in src/scene.holo and save; the page reloads by itself.';
  hint.style.cssText = 'margin-bottom:16px;color:#d9b3b3';
  const list = document.createElement('ul');
  list.style.cssText = 'padding-left:20px';
  for (const p of problems) {
    const li = document.createElement('li');
    li.textContent = `${p.line ? `Line ${p.line}: ` : ''}${p.message}`;
    li.style.cssText = 'margin-bottom:10px;white-space:pre-wrap';
    list.appendChild(li);
  }
  box.append(title, hint, list);
  document.body.appendChild(box);
}
