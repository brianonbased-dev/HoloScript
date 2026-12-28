/**
 * The starter's physics — small on purpose, and honest about it.
 * ───────────────────────────────────────────────────────────────
 * What it does:
 *   - gravity 9.81 m/s² (per object: @physics(gravity: false) turns it off)
 *   - bounces: the speed after a hit is restitution × the speed before it
 *     (two moving objects use the bouncier one's restitution); hits slower
 *     than 0.25 m/s don't bounce, so resting objects stay still
 *   - collisions weighted by mass, so momentum is conserved
 *   - friction while touching (the two frictions are combined as √(a·b))
 * What it does not do (so the checker refuses scenes that need it):
 *   - objects never tilt or spin: spheres collide as spheres, everything else
 *     as a box that stays upright; solid objects may only be turned in 90° steps
 * Fixed time step of 1/120 s. No Three.js in here, so it can be tested in Node.
 */

export const FIXED_STEP = 1 / 120;
const VELOCITY_ITERATIONS = 10;
const POSITION_ITERATIONS = 4;
const BOUNCE_THRESHOLD = 0.25; // m/s
const PENETRATION_SLOP = 0.001; // m
const POSITION_CORRECTION = 0.6;
const STATIC_FRICTION = 0.5;

/** Unscaled half-sizes of the starter's Three.js geometries. */
const UNIT_HALF = {
  cube: [0.5, 0.5, 0.5],
  cylinder: [0.5, 0.5, 0.5],
  cone: [0.5, 0.5, 0.5],
  torus: [0.7, 0.7, 0.2],
  plane: [0.5, 0.5, 0],
};

/**
 * The collision shape for an object: { shape: 'sphere', radius, offset } or
 * { shape: 'box', half: [x, y, z], offset } where offset moves the shape's
 * centre away from the object's position (planes become a 0.5 m thick slab
 * behind their visible face, so fast objects cannot pass through them).
 */
export function shapeFor(geometry, scale = 1, rotationDeg = [0, 0, 0]) {
  const s = typeof scale === 'number' ? [scale, scale, scale] : scale;
  if (geometry === 'sphere' && s[0] === s[1] && s[1] === s[2]) {
    return { shape: 'sphere', radius: 0.5 * s[0], offset: [0, 0, 0] };
  }
  const unit = geometry === 'sphere' ? [0.5, 0.5, 0.5] : UNIT_HALF[geometry] || UNIT_HALF.cube;
  const local = [unit[0] * s[0], unit[1] * s[1], unit[2] * s[2]];
  const R = rotationMatrix(rotationDeg);
  const half = [0, 1, 2].map(
    (i) =>
      Math.abs(R[i][0]) * local[0] + Math.abs(R[i][1]) * local[1] + Math.abs(R[i][2]) * local[2]
  );
  const offset = [0, 0, 0];
  if (geometry === 'plane') {
    const normal = [R[0][2], R[1][2], R[2][2]]; // where the visible face points
    for (let i = 0; i < 3; i++) {
      offset[i] = normal[i] === 0 ? 0 : -normal[i] * 0.5;
      half[i] += Math.abs(normal[i]) * 0.5;
    }
  }
  return { shape: 'box', half, offset };
}

/** Three.js Euler order XYZ: R = Rx · Ry · Rz. */
function rotationMatrix([xd, yd, zd]) {
  const [x, y, z] = [xd, yd, zd].map((d) => (d * Math.PI) / 180);
  const round = (v) => (Math.abs(v) < 1e-12 ? 0 : v);
  const [cx, sx, cy, sy, cz, sz] = [x, x, y, y, z, z].map((a, i) =>
    round(i % 2 === 0 ? Math.cos(a) : Math.sin(a))
  );
  return [
    [cy * cz, -cy * sz, sy],
    [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy],
    [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy],
  ];
}

export function createWorld({ gravity = 9.81 } = {}) {
  const bodies = new Map();
  let accumulator = 0;

  const world = {
    gravity,
    bodies,

    /**
     * mass > 0 makes a moving body; leave it out for a solid that never moves.
     * position is the object's position; the shape's offset is added here.
     */
    addBody({ id, shape, position, mass, restitution = 0.5, friction = 0.5, useGravity = true }) {
      const offset = shape.offset || [0, 0, 0];
      const body = {
        id,
        shape: shape.shape,
        radius: shape.radius,
        half: shape.half,
        offset,
        p: [position[0] + offset[0], position[1] + offset[1], position[2] + offset[2]],
        v: [0, 0, 0],
        invMass: mass > 0 ? 1 / mass : 0,
        mass: mass > 0 ? mass : Infinity,
        restitution,
        friction,
        useGravity,
        held: false,
      };
      bodies.set(id, body);
      return body;
    },

    removeBody(id) {
      bodies.delete(id);
    },

    /** The object's position (shape offset removed). */
    positionOf(id) {
      const b = bodies.get(id);
      return b ? [b.p[0] - b.offset[0], b.p[1] - b.offset[1], b.p[2] - b.offset[2]] : null;
    },

    velocityOf(id) {
      const b = bodies.get(id);
      return b ? [...b.v] : null;
    },

    /** While held, a body follows the hand and pushes others, but gravity skips it. */
    hold(id, position, dt) {
      const b = bodies.get(id);
      if (!b) return;
      const next = [
        position[0] + b.offset[0],
        position[1] + b.offset[1],
        position[2] + b.offset[2],
      ];
      b.v = dt > 0 ? next.map((n, i) => (n - b.p[i]) / dt) : [0, 0, 0];
      b.p = next;
      b.held = true;
    },

    release(id, velocity = [0, 0, 0]) {
      const b = bodies.get(id);
      if (!b) return;
      b.held = false;
      b.v = [...velocity];
    },

    /** Advance by dt seconds (at most 0.1 s per call), in fixed 1/120 s steps. */
    step(dt) {
      accumulator += Math.min(Math.max(dt, 0), 0.1);
      while (accumulator >= FIXED_STEP) {
        substep(FIXED_STEP);
        accumulator -= FIXED_STEP;
      }
    },
  };

  function moving(b) {
    return b.invMass > 0 && !b.held;
  }

  function substep(h) {
    const list = [...bodies.values()];
    for (const b of list) {
      if (!moving(b)) continue;
      if (b.useGravity) b.v[1] -= world.gravity * h;
      for (let i = 0; i < 3; i++) b.p[i] += b.v[i] * h;
    }

    const contacts = findContacts(list);
    for (const c of contacts) {
      const vn = dot(sub(c.b.v, c.a.v), c.n);
      const e = combinedRestitution(c.a, c.b);
      c.targetVn = 0;
      c.mirror = 0;
      if (vn < -BOUNCE_THRESHOLD) {
        // The hit is seen once the body is already `depth` inside, a moment
        // after it really happened. Against a solid that never moves, undo
        // that: bounce with the speed it had at the surface (falling the extra
        // depth added 2·g·depth to its speed²), and put it where it would be
        // by now, e·depth outside instead of depth inside. This keeps bounce
        // heights at restitution² × the drop height.
        let speed = -vn;
        const mover = moving(c.b) ? c.b : c.a;
        const fixed = mover === c.b ? c.a : c.b;
        if (fixed.invMass === 0 && !fixed.held) {
          const facesUp = mover === c.b ? c.n[1] : -c.n[1];
          if (facesUp > 0 && mover.useGravity) {
            speed = Math.sqrt(Math.max(speed * speed - 2 * world.gravity * c.depth * facesUp, 0));
          }
          c.mirror = (1 + e) * c.depth;
        }
        c.targetVn = e * speed;
      }
      c.normalImpulse = 0;
      c.frictionUsed = 0;
      c.mu = Math.sqrt(frictionOf(c.a) * frictionOf(c.b));
    }
    for (let k = 0; k < VELOCITY_ITERATIONS; k++) {
      for (const c of contacts) solveVelocity(c);
    }
    for (const c of contacts) {
      if (c.mirror <= 0) continue;
      if (moving(c.b)) addScaled(c.b.p, c.n, c.mirror);
      else addScaled(c.a.p, c.n, -c.mirror);
    }

    for (let k = 0; k < POSITION_ITERATIONS; k++) {
      for (const c of findContacts(list)) correctPosition(c);
    }
  }

  return world;
}

function frictionOf(b) {
  return b.invMass > 0 ? b.friction : STATIC_FRICTION;
}

function combinedRestitution(a, b) {
  const am = a.invMass > 0 && !a.held;
  const bm = b.invMass > 0 && !b.held;
  if (am && bm) return Math.max(a.restitution, b.restitution);
  return am ? a.restitution : b.restitution;
}

function inverseMass(b) {
  return b.held ? 0 : b.invMass;
}

function solveVelocity(c) {
  const ia = inverseMass(c.a);
  const ib = inverseMass(c.b);
  const sum = ia + ib;
  if (sum === 0) return;

  // Normal: push apart until the separating speed reaches the target.
  const vn = dot(sub(c.b.v, c.a.v), c.n);
  let dj = (c.targetVn - vn) / sum;
  const total = Math.max(c.normalImpulse + dj, 0);
  dj = total - c.normalImpulse;
  c.normalImpulse = total;
  addScaled(c.a.v, c.n, -dj * ia);
  addScaled(c.b.v, c.n, dj * ib);

  // Friction: slow the sliding, limited by mu × the normal push so far.
  const rel = sub(c.b.v, c.a.v);
  const tangent = sub(rel, scale(c.n, dot(rel, c.n)));
  const speed = Math.hypot(tangent[0], tangent[1], tangent[2]);
  if (speed < 1e-9) return;
  const t = scale(tangent, 1 / speed);
  const available = c.mu * c.normalImpulse - c.frictionUsed;
  const jt = Math.min(speed / sum, Math.max(available, 0));
  c.frictionUsed += jt;
  addScaled(c.a.v, t, jt * ia);
  addScaled(c.b.v, t, -jt * ib);
}

function correctPosition(c) {
  const ia = inverseMass(c.a);
  const ib = inverseMass(c.b);
  const sum = ia + ib;
  if (sum === 0) return;
  const amount = (Math.max(c.depth - PENETRATION_SLOP, 0) * POSITION_CORRECTION) / sum;
  addScaled(c.a.p, c.n, -amount * ia);
  addScaled(c.b.p, c.n, amount * ib);
}

function findContacts(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (inverseMass(a) === 0 && inverseMass(b) === 0) continue;
      const hit = collide(a, b);
      if (hit) out.push({ a, b, n: hit.n, depth: hit.depth });
    }
  }
  return out;
}

/** Contact normal points from a to b. */
export function collide(a, b) {
  if (a.shape === 'sphere' && b.shape === 'sphere') return sphereSphere(a, b);
  if (a.shape === 'sphere') {
    const hit = sphereBox(a, b);
    return hit && { n: scale(hit.n, -1), depth: hit.depth };
  }
  if (b.shape === 'sphere') return sphereBox(b, a);
  return boxBox(a.p, a.half, b.p, b.half);
}

function sphereSphere(a, b) {
  const d = sub(b.p, a.p);
  const dist = Math.hypot(d[0], d[1], d[2]);
  const r = a.radius + b.radius;
  if (dist >= r) return null;
  const n = dist > 1e-9 ? scale(d, 1 / dist) : [0, 1, 0];
  return { n, depth: r - dist };
}

/** Normal points from the box to the sphere. */
function sphereBox(sphere, box) {
  const q = [0, 1, 2].map((i) =>
    Math.min(Math.max(sphere.p[i], box.p[i] - box.half[i]), box.p[i] + box.half[i])
  );
  const d = sub(sphere.p, q);
  const dist = Math.hypot(d[0], d[1], d[2]);
  if (dist >= sphere.radius) return null;
  if (dist > 1e-9) return { n: scale(d, 1 / dist), depth: sphere.radius - dist };
  const r = sphere.radius;
  return boxBox(box.p, box.half, sphere.p, [r, r, r]);
}

function boxBox(pa, ha, pb, hb) {
  const d = sub(pb, pa);
  let axis = -1;
  let depth = Infinity;
  for (let i = 0; i < 3; i++) {
    const overlap = ha[i] + hb[i] - Math.abs(d[i]);
    if (overlap <= 0) return null;
    // Prefer the vertical axis on ties so stacks settle upright.
    if (overlap < depth - 1e-12 || (Math.abs(overlap - depth) <= 1e-12 && i === 1)) {
      depth = overlap;
      axis = i;
    }
  }
  const n = [0, 0, 0];
  n[axis] = d[axis] < 0 ? -1 : 1;
  return { n, depth };
}

// ─── Small vector helpers ─────────────────────────────────────
function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function scale(a, k) {
  return [a[0] * k, a[1] * k, a[2] * k];
}
function addScaled(target, v, k) {
  target[0] += v[0] * k;
  target[1] += v[1] * k;
  target[2] += v[2] * k;
}
