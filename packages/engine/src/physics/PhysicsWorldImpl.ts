import type { Vector3 } from '@holoscript/core';
/**
 * PhysicsWorldImpl.ts
 *
 * Physics world implementation with broadphase collision detection,
 * constraint solving, and spatial queries.
 *
 * @module physics
 */

import {
  IVector3,
  IQuaternion,
  ITransform,
  IPhysicsMaterial,
  IRigidBodyConfig,
  IRigidBodyState,
  IPhysicsWorld,
  IPhysicsWorldConfig,
  Constraint,
  CollisionShape,
  ICollisionEvent,
  ITriggerEvent,
  ICollisionFilter,
  IRay,
  IRaycastHit,
  IRaycastOptions,
  IOverlapResult,
  PHYSICS_DEFAULTS,
} from './PhysicsTypes';
import { RigidBody } from './PhysicsBody';
import { IslandDetector } from './IslandDetector';
import { ConstraintSolver } from './ConstraintSolver';

// ============================================================================
// Vector Math Utilities (used by GJK/EPA)
// ============================================================================

function vec3Dot(a: IVector3, b: IVector3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vec3Cross(a: IVector3, b: IVector3): IVector3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function vec3Sub(a: IVector3, b: IVector3): IVector3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vec3Add(a: IVector3, b: IVector3): IVector3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vec3Scale(v: IVector3, s: number): IVector3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function vec3Negate(v: IVector3): IVector3 {
  return [-v[0], -v[1], -v[2]];
}

function vec3Length(v: IVector3): number {
  return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

function vec3LengthSq(v: IVector3): number {
  return v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
}

function vec3Normalize(v: IVector3): IVector3 {
  const len = vec3Length(v);
  if (len < 1e-10) return [0, 1, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function rotateVector(v: IVector3, q: IQuaternion): IVector3 {
  const qx = q[0],
    qy = q[1],
    qz = q[2],
    qw = q[3];
  const r00 = 1 - 2 * (qy * qy + qz * qz);
  const r01 = 2 * (qx * qy - qz * qw);
  const r02 = 2 * (qx * qz + qy * qw);
  const r10 = 2 * (qx * qy + qz * qw);
  const r11 = 1 - 2 * (qx * qx + qz * qz);
  const r12 = 2 * (qy * qz - qx * qw);
  const r20 = 2 * (qx * qz - qy * qw);
  const r21 = 2 * (qy * qz + qx * qw);
  const r22 = 1 - 2 * (qx * qx + qy * qy);
  return [
    r00 * v[0] + r01 * v[1] + r02 * v[2],
    r10 * v[0] + r11 * v[1] + r12 * v[2],
    r20 * v[0] + r21 * v[1] + r22 * v[2],
  ];
}

function inverseRotateVector(v: IVector3, q: IQuaternion): IVector3 {
  return rotateVector(v, [-q[0], -q[1], -q[2], q[3]]);
}

/**
 * Triple product: (a x b) x c  -- used in GJK for perpendicular direction
 */
function vec3TripleProduct(a: IVector3, b: IVector3, c: IVector3): IVector3 {
  return vec3Cross(vec3Cross(a, b), c);
}

// ============================================================================
// GJK/EPA Support Function
// ============================================================================

/**
 * Returns the farthest point of a collision shape in a given direction (world space).
 * This is the "support function" needed by GJK.
 *
 * @param shape     Collision shape descriptor
 * @param position  Body centre in world space
 * @param direction Query direction in world space (need not be unit length)
 * @param rotation  Body orientation quaternion [qx,qy,qz,qw], optional.
 *                  When provided, box and cylinder support transform the
 *                  direction into body-local space before selecting extremal
 *                  vertices/points. (Capsule and cone do not yet -- pre-existing,
 *                  out of scope here.)
 */
function shapeSupport(
  shape: CollisionShape,
  position: IVector3,
  direction: IVector3,
  rotation?: IQuaternion
): IVector3 {
  switch (shape.type) {
    case 'sphere': {
      const norm = vec3Normalize(direction);
      return vec3Add(position, vec3Scale(norm, shape.radius));
    }
    case 'box': {
      const he = shape.halfExtents;
      // Rotate direction into body-local space so we can correctly select the
      // extremal half-extent vertex for any orientation.
      let localDir: IVector3;
      if (rotation) {
        // Rotate world direction into body-local frame: localDir = R^T * direction
        // R^T applied to a vector = rotate by conjugate quaternion
        const qx = rotation[0],
          qy = rotation[1],
          qz = rotation[2],
          qw = rotation[3];
        // Conjugate quaternion (same rotation, reversed)
        const cqx = -qx,
          cqy = -qy,
          cqz = -qz,
          cqw = qw;
        // Rotate direction by conjugate: q' * v * q
        const dx = direction[0],
          dy = direction[1],
          dz = direction[2];
        // Quaternion-vector rotation via sandwich product
        const ix = cqw * dx + cqy * dz - cqz * dy;
        const iy = cqw * dy + cqz * dx - cqx * dz;
        const iz = cqw * dz + cqx * dy - cqy * dx;
        const iw = -cqx * dx - cqy * dy - cqz * dz;
        localDir = [
          ix * cqw + iw * -cqx + iy * -cqz - iz * -cqy,
          iy * cqw + iw * -cqy + iz * -cqx - ix * -cqz,
          iz * cqw + iw * -cqz + ix * -cqy - iy * -cqx,
        ];
        // Note: for the conjugate, the rotation of the result is done with the original q.
        // Simplified: use rotation matrix R^T rows (= R columns)
        const r00 = 1 - 2 * (qy * qy + qz * qz);
        const r01 = 2 * (qx * qy - qz * qw);
        const r02 = 2 * (qx * qz + qy * qw);
        const r10 = 2 * (qx * qy + qz * qw);
        const r11 = 1 - 2 * (qx * qx + qz * qz);
        const r12 = 2 * (qy * qz - qx * qw);
        const r20 = 2 * (qx * qz - qy * qw);
        const r21 = 2 * (qy * qz + qx * qw);
        const r22 = 1 - 2 * (qx * qx + qy * qy);
        // R^T * direction (rows of R^T = columns of R)
        localDir = [
          r00 * dx + r10 * dy + r20 * dz,
          r01 * dx + r11 * dy + r21 * dz,
          r02 * dx + r12 * dy + r22 * dz,
        ];
      } else {
        localDir = direction;
      }
      // Select extremal vertex in local space
      const localSupport: IVector3 = [
        localDir[0] >= 0 ? he[0] : -he[0],
        localDir[1] >= 0 ? he[1] : -he[1],
        localDir[2] >= 0 ? he[2] : -he[2],
      ];
      if (rotation) {
        // Rotate support back to world space: worldSupport = R * localSupport
        const qx = rotation[0],
          qy = rotation[1],
          qz = rotation[2],
          qw = rotation[3];
        const r00 = 1 - 2 * (qy * qy + qz * qz);
        const r01 = 2 * (qx * qy - qz * qw);
        const r02 = 2 * (qx * qz + qy * qw);
        const r10 = 2 * (qx * qy + qz * qw);
        const r11 = 1 - 2 * (qx * qx + qz * qz);
        const r12 = 2 * (qy * qz - qx * qw);
        const r20 = 2 * (qx * qz - qy * qw);
        const r21 = 2 * (qy * qz + qx * qw);
        const r22 = 1 - 2 * (qx * qx + qy * qy);
        const lx = localSupport[0],
          ly = localSupport[1],
          lz = localSupport[2];
        return [
          position[0] + r00 * lx + r01 * ly + r02 * lz,
          position[1] + r10 * lx + r11 * ly + r12 * lz,
          position[2] + r20 * lx + r21 * ly + r22 * lz,
        ];
      }
      return [
        position[0] + localSupport[0],
        position[1] + localSupport[1],
        position[2] + localSupport[2],
      ];
    }
    case 'capsule': {
      // Capsule = line segment + sphere sweep
      const halfH = shape.height / 2;
      const r = shape.radius;
      const axis = shape.axis ?? 'y';
      let segDir: IVector3;
      if (axis === 'x') segDir = [1, 0, 0];
      else if (axis === 'z') segDir = [0, 0, 1];
      else segDir = [0, 1, 0];

      // Pick the endpoint of the line segment farthest along direction
      const dotSeg = vec3Dot(direction, segDir);
      const endPoint =
        dotSeg >= 0
          ? vec3Add(position, vec3Scale(segDir, halfH))
          : vec3Sub(position, vec3Scale(segDir, halfH));

      // Then extend by sphere radius in the direction
      const norm = vec3Normalize(direction);
      return vec3Add(endPoint, vec3Scale(norm, r));
    }
    case 'cylinder': {
      const halfH = shape.height / 2;
      const r = shape.radius;
      const axis = shape.axis ?? 'y';
      let axisDir: IVector3;
      if (axis === 'x') axisDir = [1, 0, 0];
      else if (axis === 'z') axisDir = [0, 0, 1];
      else axisDir = [0, 1, 0];

      // Rotate the query direction into the cylinder's local frame (mirrors
      // the box case's local-space support pattern above) so the extremal
      // point can be found using shape.axis directly, then rotate the
      // resulting local support point back to world space. When `rotation`
      // is undefined this is a no-op and behavior is byte-identical to the
      // pre-fix world-space-only logic.
      const localDir = rotation ? inverseRotateVector(direction, rotation) : direction;

      // Component of localDir along axis
      const dotAxis = vec3Dot(localDir, axisDir);
      const axisPoint = dotAxis >= 0 ? vec3Scale(axisDir, halfH) : vec3Scale(axisDir, -halfH);

      // Component of localDir perpendicular to axis
      const perpDir = vec3Sub(localDir, vec3Scale(axisDir, dotAxis));
      const perpLen = vec3Length(perpDir);
      const discPoint: IVector3 = perpLen > 1e-10 ? vec3Scale(perpDir, r / perpLen) : [0, 0, 0];

      const localSupport = vec3Add(axisPoint, discPoint);
      const worldSupport = rotation ? rotateVector(localSupport, rotation) : localSupport;

      return vec3Add(position, worldSupport);
    }
    case 'cone': {
      // Cone along Y-axis: apex at +height/2, base center at -height/2 with given radius
      const halfH = shape.height / 2;
      const r = shape.radius;
      const apex: IVector3 = [0, halfH, 0];

      // Direction projected onto the XZ plane
      const perpDir: IVector3 = [direction[0], 0, direction[2]];
      const perpLen = vec3Length(perpDir);

      // Base center point farthest in direction on the base disc
      const baseCenter: IVector3 = [0, -halfH, 0];
      const basePoint =
        perpLen > 1e-10 ? vec3Add(baseCenter, vec3Scale(perpDir, r / perpLen)) : baseCenter;

      // Pick whichever support point is farthest along direction
      const dotApex = vec3Dot(apex, direction);
      const dotBase = vec3Dot(basePoint, direction);

      return dotApex >= dotBase ? vec3Add(position, apex) : vec3Add(position, basePoint);
    }
    case 'convex': {
      const verts = shape.vertices;
      if (isTurned(rotation)) {
        // Looked for as the shape sees it, and turned back.
        const local = shapeSupport(shape, [0, 0, 0], inverseRotateVector(direction, rotation));
        return vec3Add(position, rotateVector(local, rotation));
      }
      // Brute-force search through vertices
      let bestDot = -Infinity;
      let bestPoint: IVector3 = position;
      for (let i = 0; i < verts.length; i += 3) {
        const vx = verts[i] + position[0];
        const vy = verts[i + 1] + position[1];
        const vz = verts[i + 2] + position[2];
        const d = vx * direction[0] + vy * direction[1] + vz * direction[2];
        if (d > bestDot) {
          bestDot = d;
          bestPoint = [vx, vy, vz];
        }
      }
      return bestPoint;
    }
    default: {
      // Fallback: treat as unit sphere
      const norm = vec3Normalize(direction);
      return vec3Add(position, norm);
    }
  }
}

function isTurned(rotation?: IQuaternion): rotation is IQuaternion {
  return !!rotation && (rotation[0] !== 0 || rotation[1] !== 0 || rotation[2] !== 0);
}

/** What bumping reads of a body, or of one solid piece of it. `whole` is the middle of the body a piece is in. */
type Piece = Pick<RigidBody, 'shape' | 'position' | 'rotation' | 'inverseMass'> & { whole?: IVector3; box?: IAABB };
/** How deep two boxes are in each other. Below nothing when they are apart. */
function shared({ min: a, max: b }: IAABB, { min: c, max: d }: IAABB): number {
  return Math.min(b[0] - c[0], d[0] - a[0], b[1] - c[1], d[1] - a[1], b[2] - c[2], d[2] - a[2]);
}
const piecesNow = new WeakMap<object, { at: string; pieces: Required<Piece>[] }>();

/** A convex shape's own bounds, worked out once: a shape's points do not change. */
const boundsOfConvex = new WeakMap<object, IAABB>();
function convexBounds(vertices: number[]): IAABB {
  let bounds = boundsOfConvex.get(vertices);
  if (bounds) return bounds;
  const empty = vertices.length < 3;
  const min: IVector3 = empty ? [0, 0, 0] : [Infinity, Infinity, Infinity];
  const max: IVector3 = empty ? [0, 0, 0] : [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < vertices.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], vertices[i + axis]);
      max[axis] = Math.max(max[axis], vertices[i + axis]);
    }
  }
  bounds = { min, max };
  boundsOfConvex.set(vertices, bounds);
  return bounds;
}

/**
 * Minkowski difference support: support_A(d) - support_B(-d).
 * Optional body orientations are forwarded to the per-shape support function.
 */
function minkowskiSupport(
  shapeA: CollisionShape,
  posA: IVector3,
  shapeB: CollisionShape,
  posB: IVector3,
  direction: IVector3,
  rotA?: IQuaternion,
  rotB?: IQuaternion
): IVector3 {
  const pointA = shapeSupport(shapeA, posA, direction, rotA);
  const pointB = shapeSupport(shapeB, posB, vec3Negate(direction), rotB);
  return vec3Sub(pointA, pointB);
}

// ============================================================================
// GJK Algorithm (3D)
// ============================================================================

/** Maximum GJK iterations to prevent infinite loops */
const GJK_MAX_ITERATIONS = 64;
/** EPA tolerance for convergence */
const EPA_TOLERANCE = 1e-6;
/** Maximum EPA iterations */
const EPA_MAX_ITERATIONS = 64;
/** Maximum EPA faces */
const EPA_MAX_FACES = 128;

interface GJKResult {
  intersects: boolean;
  simplex: IVector3[]; // final simplex (tetrahedron if intersecting)
}

/**
 * GJK intersection test between two convex shapes.
 *
 * Returns whether the Minkowski difference contains the origin and,
 * if so, the final simplex (tetrahedron) for use by EPA.
 *
 * @param rotA  Optional orientation of shape A.  Forwarded to the box support
 *              function so GJK correctly handles oriented boxes.
 * @param rotB  Optional orientation of shape B.
 */
function gjk(
  shapeA: CollisionShape,
  posA: IVector3,
  shapeB: CollisionShape,
  posB: IVector3,
  rotA?: IQuaternion,
  rotB?: IQuaternion
): GJKResult {
  // Initial direction: from A to B
  let direction = vec3Sub(posB, posA);
  if (vec3LengthSq(direction) < 1e-10) {
    direction = [1, 0, 0];
  }

  const simplex: IVector3[] = [];
  const a = minkowskiSupport(shapeA, posA, shapeB, posB, direction, rotA, rotB);
  simplex.push(a);

  // If the first support point doesn't pass the origin, no intersection
  if (vec3Dot(a, direction) < 0) {
    return { intersects: false, simplex };
  }

  direction = vec3Negate(a);

  for (let iter = 0; iter < GJK_MAX_ITERATIONS; iter++) {
    const newPoint = minkowskiSupport(shapeA, posA, shapeB, posB, direction, rotA, rotB);

    // If the new point didn't pass the origin along direction, no intersection
    if (vec3Dot(newPoint, direction) < 0) {
      return { intersects: false, simplex };
    }

    simplex.push(newPoint);

    // Process the simplex and get the new search direction
    const result = doSimplex(simplex, direction);
    if (result.containsOrigin) {
      return { intersects: true, simplex };
    }
    direction = result.direction;

    // Safety: if direction is degenerate, bail
    if (vec3LengthSq(direction) < 1e-20) {
      return { intersects: false, simplex };
    }
  }

  // Timed out -- assume no intersection
  return { intersects: false, simplex };
}

interface SimplexResult {
  containsOrigin: boolean;
  direction: IVector3;
}

/**
 * Process the simplex. Modifies `simplex` in-place (may remove vertices).
 * Returns the new search direction or indicates origin is enclosed.
 *
 * The newest point is always the last element (simplex[simplex.length-1]).
 */
function doSimplex(simplex: IVector3[], direction: IVector3): SimplexResult {
  switch (simplex.length) {
    case 2:
      return doSimplexLine(simplex, direction);
    case 3:
      return doSimplexTriangle(simplex, direction);
    case 4:
      return doSimplexTetrahedron(simplex, direction);
    default:
      // Should not happen
      return { containsOrigin: false, direction };
  }
}

/**
 * Line case: simplex = [B, A]  (A is newest)
 */
function doSimplexLine(simplex: IVector3[], _direction: IVector3): SimplexResult {
  const a = simplex[1]; // newest
  const b = simplex[0];

  const ab = vec3Sub(b, a);
  const ao = vec3Negate(a); // origin - a

  if (vec3Dot(ab, ao) > 0) {
    // Origin is in the region between A and B
    // Direction perpendicular to AB toward origin
    const newDir = vec3TripleProduct(ab, ao, ab);
    // If triple product is zero, AB and AO are parallel
    if (vec3LengthSq(newDir) < 1e-20) {
      // Pick any perpendicular
      const perp = vec3Perpendicular(ab);
      return { containsOrigin: false, direction: perp };
    }
    return { containsOrigin: false, direction: newDir };
  } else {
    // Origin is beyond A; drop B
    simplex.splice(0, 1); // remove B, leaving [A]
    return { containsOrigin: false, direction: ao };
  }
}

/**
 * Triangle case: simplex = [C, B, A]  (A is newest)
 */
function doSimplexTriangle(simplex: IVector3[], _direction: IVector3): SimplexResult {
  const a = simplex[2]; // newest
  const b = simplex[1];
  const c = simplex[0];

  const ab = vec3Sub(b, a);
  const ac = vec3Sub(c, a);
  const ao = vec3Negate(a);

  const abc = vec3Cross(ab, ac); // triangle normal

  // Check if origin is outside edge AC (on the side away from B)
  const acPerp = vec3Cross(abc, ac);
  if (vec3Dot(acPerp, ao) > 0) {
    if (vec3Dot(ac, ao) > 0) {
      // Region AC: remove B
      simplex.splice(1, 1); // [C, A]
      const newDir = vec3TripleProduct(ac, ao, ac);
      if (vec3LengthSq(newDir) < 1e-20)
        return { containsOrigin: false, direction: vec3Perpendicular(ac) };
      return { containsOrigin: false, direction: newDir };
    } else {
      // Region A or AB
      return doSimplexLineCheck(simplex, a, b, ao, ab);
    }
  }

  // Check if origin is outside edge AB (on the side away from C)
  const abPerp = vec3Cross(ab, abc);
  if (vec3Dot(abPerp, ao) > 0) {
    return doSimplexLineCheck(simplex, a, b, ao, ab);
  }

  // Origin is within the triangle prism. Check above or below.
  if (vec3Dot(abc, ao) > 0) {
    // Above the triangle
    // simplex stays [C, B, A], direction = abc
    return { containsOrigin: false, direction: abc };
  } else {
    // Below the triangle. Rewind the winding.
    // swap B and C so normal points toward origin
    simplex[0] = b;
    simplex[1] = c;
    return { containsOrigin: false, direction: vec3Negate(abc) };
  }
}

/**
 * Helper for triangle case: check AB edge region
 */
function doSimplexLineCheck(
  simplex: IVector3[],
  a: IVector3,
  b: IVector3,
  ao: IVector3,
  ab: IVector3
): SimplexResult {
  if (vec3Dot(ab, ao) > 0) {
    // Region AB: keep only A and B
    simplex.length = 0;
    simplex.push(b, a);
    const newDir = vec3TripleProduct(ab, ao, ab);
    if (vec3LengthSq(newDir) < 1e-20)
      return { containsOrigin: false, direction: vec3Perpendicular(ab) };
    return { containsOrigin: false, direction: newDir };
  } else {
    // Region A only
    simplex.length = 0;
    simplex.push(a);
    return { containsOrigin: false, direction: ao };
  }
}

/**
 * Tetrahedron case: simplex = [D, C, B, A]  (A is newest)
 */
function doSimplexTetrahedron(simplex: IVector3[], _direction: IVector3): SimplexResult {
  const a = simplex[3]; // newest
  const b = simplex[2];
  const c = simplex[1];
  const d = simplex[0];

  const ab = vec3Sub(b, a);
  const ac = vec3Sub(c, a);
  const ad = vec3Sub(d, a);
  const ao = vec3Negate(a);

  // Face normals pointing outward from the tetrahedron
  const abcNorm = vec3Cross(ab, ac);
  const acdNorm = vec3Cross(ac, ad);
  const adbNorm = vec3Cross(ad, ab);

  // Ensure normals point away from the opposite vertex by checking against
  // the direction from A to the centroid of the opposite face's complement
  // Instead, check if the opposite vertex is on the negative side
  // For face ABC: if D is on the negative side, normal points away from D
  if (vec3Dot(abcNorm, ad) > 0) {
    // Normal points toward D, flip it
    abcNorm[0] = -abcNorm[0];
    abcNorm[1] = -abcNorm[1];
    abcNorm[2] = -abcNorm[2];
  }
  if (vec3Dot(acdNorm, ab) > 0) {
    acdNorm[0] = -acdNorm[0];
    acdNorm[1] = -acdNorm[1];
    acdNorm[2] = -acdNorm[2];
  }
  if (vec3Dot(adbNorm, ac) > 0) {
    adbNorm[0] = -adbNorm[0];
    adbNorm[1] = -adbNorm[1];
    adbNorm[2] = -adbNorm[2];
  }

  // Check which face(s) the origin is in front of
  const abcDot = vec3Dot(abcNorm, ao);
  const acdDot = vec3Dot(acdNorm, ao);
  const adbDot = vec3Dot(adbNorm, ao);

  if (abcDot > 0) {
    // Origin is outside face ABC -- remove D
    simplex.splice(0, 1); // [C, B, A]
    return doSimplexTriangle(simplex, abcNorm);
  }

  if (acdDot > 0) {
    // Origin is outside face ACD -- remove B
    simplex.splice(2, 1); // [D, C, A]
    return doSimplexTriangle(simplex, acdNorm);
  }

  if (adbDot > 0) {
    // Origin is outside face ADB -- remove C
    simplex.splice(1, 1); // [D, B, A]
    return doSimplexTriangle(simplex, adbNorm);
  }

  // Origin is inside the tetrahedron
  return { containsOrigin: true, direction: [0, 0, 0] };
}

/**
 * Returns an arbitrary vector perpendicular to v.
 */
function vec3Perpendicular(v: IVector3): IVector3 {
  if (Math.abs(v[0]) < 0.9) {
    return vec3Normalize(vec3Cross(v, [1, 0, 0]));
  }
  return vec3Normalize(vec3Cross(v, [0, 1, 0]));
}

// ============================================================================
// EPA Algorithm (Expanding Polytope Algorithm)
// ============================================================================

interface EPAFace {
  a: number;
  b: number;
  c: number;
  normal: IVector3;
  distance: number;
}

interface EPAResult {
  normal: IVector3;
  penetration: number;
}

/**
 * EPA: Given a simplex (tetrahedron) that contains the origin, expand the polytope
 * to find the closest face to the origin, yielding contact normal and penetration depth.
 */
function epa(
  simplex: IVector3[],
  shapeA: CollisionShape,
  posA: IVector3,
  shapeB: CollisionShape,
  posB: IVector3,
  rotA?: IQuaternion,
  rotB?: IQuaternion
): EPAResult {
  // The simplex should be a tetrahedron (4 points)
  // Build initial polytope from the 4 faces
  const polytope: IVector3[] = [...simplex];

  // Create 4 faces with outward-pointing normals
  const faces: EPAFace[] = [];
  // Faces: [0,1,2], [0,2,3], [0,3,1], [1,3,2]
  const faceIndices: [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 1],
    [1, 3, 2],
  ];

  // Compute centroid to ensure normals point outward
  const centroid: IVector3 = [
    (polytope[0][0] + polytope[1][0] + polytope[2][0] + polytope[3][0]) / 4,
    (polytope[0][1] + polytope[1][1] + polytope[2][1] + polytope[3][1]) / 4,
    (polytope[0][2] + polytope[1][2] + polytope[2][2] + polytope[3][2]) / 4,
  ];

  for (const [ia, ib, ic] of faceIndices) {
    const face = buildEPAFace(polytope, ia, ib, ic, centroid);
    if (face) faces.push(face);
  }

  for (let iter = 0; iter < EPA_MAX_ITERATIONS; iter++) {
    if (faces.length === 0) break;

    // Find closest face to origin
    let closestIdx = 0;
    let closestDist = faces[0].distance;
    for (let i = 1; i < faces.length; i++) {
      if (faces[i].distance < closestDist) {
        closestDist = faces[i].distance;
        closestIdx = i;
      }
    }

    const closestFace = faces[closestIdx];
    const searchDir = closestFace.normal;

    // Get new support point in the direction of the closest face normal
    const newPoint = minkowskiSupport(shapeA, posA, shapeB, posB, searchDir, rotA, rotB);
    const newDist = vec3Dot(newPoint, searchDir);

    // Check convergence
    if (newDist - closestDist < EPA_TOLERANCE) {
      return {
        normal: closestFace.normal,
        penetration: closestDist,
      };
    }

    // Limit polytope size
    if (polytope.length >= EPA_MAX_FACES) {
      return {
        normal: closestFace.normal,
        penetration: closestDist,
      };
    }

    // Add the new point to the polytope
    const newIdx = polytope.length;
    polytope.push(newPoint);

    // Find and remove all faces visible from the new point
    // A face is visible if the new point is in front of it
    const edges: [number, number][] = [];
    const removedFaces: number[] = [];

    for (let i = faces.length - 1; i >= 0; i--) {
      const face = faces[i];
      const toNew = vec3Sub(newPoint, polytope[face.a]);
      if (vec3Dot(face.normal, toNew) > 0) {
        // This face is visible from the new point; record its edges
        addEdge(edges, face.a, face.b);
        addEdge(edges, face.b, face.c);
        addEdge(edges, face.c, face.a);
        removedFaces.push(i);
      }
    }

    // Remove faces back to front to preserve indices
    for (const idx of removedFaces) {
      faces.splice(idx, 1);
    }

    // Create new faces from the horizon edges to the new point
    const newCentroid: IVector3 = [
      (centroid[0] * (polytope.length - 1)) / polytope.length + newPoint[0] / polytope.length,
      (centroid[1] * (polytope.length - 1)) / polytope.length + newPoint[1] / polytope.length,
      (centroid[2] * (polytope.length - 1)) / polytope.length + newPoint[2] / polytope.length,
    ];

    for (const [edgeA, edgeB] of edges) {
      const face = buildEPAFace(polytope, edgeA, edgeB, newIdx, newCentroid);
      if (face) faces.push(face);
    }
  }

  // Fallback: return best result found
  if (faces.length > 0) {
    let closestIdx = 0;
    let closestDist = faces[0].distance;
    for (let i = 1; i < faces.length; i++) {
      if (faces[i].distance < closestDist) {
        closestDist = faces[i].distance;
        closestIdx = i;
      }
    }
    return {
      normal: faces[closestIdx].normal,
      penetration: faces[closestIdx].distance,
    };
  }

  // Ultimate fallback
  return {
    normal: [0, 1, 0],
    penetration: 0,
  };
}

/**
 * Build an EPA face from three vertex indices, ensuring the normal points
 * away from the centroid.
 */
function buildEPAFace(
  polytope: IVector3[],
  ia: number,
  ib: number,
  ic: number,
  centroid: IVector3
): EPAFace | null {
  const a = polytope[ia];
  const b = polytope[ib];
  const c = polytope[ic];

  const ab = vec3Sub(b, a);
  const ac = vec3Sub(c, a);
  let normal = vec3Cross(ab, ac);
  const len = vec3Length(normal);

  if (len < 1e-10) {
    // Degenerate face
    return null;
  }

  normal = vec3Scale(normal, 1 / len);

  // Ensure normal points away from centroid
  const faceToCentroid = vec3Sub(centroid, a);
  if (vec3Dot(normal, faceToCentroid) > 0) {
    normal = vec3Negate(normal);
    // Also swap winding so edges are consistent
    return {
      a: ia,
      b: ic,
      c: ib,
      normal,
      distance: Math.abs(vec3Dot(normal, a)),
    };
  }

  return {
    a: ia,
    b: ib,
    c: ic,
    normal,
    distance: Math.abs(vec3Dot(normal, a)),
  };
}

/**
 * Add an edge to the edge list. If the reverse edge already exists,
 * remove it (shared edge = not on the horizon).
 */
function addEdge(edges: [number, number][], a: number, b: number): void {
  // Check if reverse edge already exists
  for (let i = edges.length - 1; i >= 0; i--) {
    if (edges[i][0] === b && edges[i][1] === a) {
      // Shared edge, remove both
      edges.splice(i, 1);
      return;
    }
  }
  edges.push([a, b]);
}

/**
 * AABB for broadphase
 */
interface IAABB {
  min: IVector3;
  max: IVector3;
}

/**
 * Collision pair
 */
interface ICollisionPair {
  bodyA: RigidBody;
  bodyB: RigidBody;
}

/**
 * Constraint instance
 */
interface IConstraintInstance {
  config: Constraint;
  bodyA: RigidBody;
  bodyB: RigidBody | null;
  enabled: boolean;
}

/** How much of their speed two things keep when they meet: the softer decides, when both say how stiff they are. */
function restitutionOf(a: IPhysicsMaterial, b: IPhysicsMaterial): number {
  const both = (a.stiffness ?? 0) + (b.stiffness ?? 0);
  if (a.stiffness === undefined || b.stiffness === undefined || !both) return Math.min(a.restitution, b.restitution);
  return (a.restitution * b.stiffness + b.restitution * a.stiffness) / both;
}

/** Two bodies where they touch, for working that out again. */
interface Touch {
  a: RigidBody;
  b: RigidBody;
  contact: { normal: IVector3; impulse: number };
  /** From the middle of each to there, for a ball. Anything else is not turned by it. */
  arms: [IVector3, IVector3];
  /** How fast they part after a bounce. */
  parts: number;
  friction: number;
  /** What has held them from slipping so far, as an impulse. */
  held: IVector3;
}

/** How fast the second goes past the first where they touch. */
function slipOf(a: RigidBody, b: RigidBody, arms: Touch['arms']): IVector3 {
  const [mine, its] = [a, b].map((body, i) =>
    body.shape.type === 'sphere' ? vec3Add(body.linearVelocity, vec3Cross(body.angularVelocity, arms[i])) : body.linearVelocity
  );
  return vec3Sub(its, mine);
}

/**
 * Physics world implementation
 */
export class PhysicsWorldImpl implements IPhysicsWorld {
  private config: Required<IPhysicsWorldConfig>;
  private bodies: Map<string, RigidBody> = new Map();
  private constraints: Map<string, IConstraintInstance> = new Map();
  private collisionEvents: ICollisionEvent[] = [];
  private triggerEvents: ITriggerEvent[] = [];
  private islandDetector: IslandDetector;
  /** Full-featured sequential-impulse solver used for all non-distance constraint types. */
  private constraintSolver: ConstraintSolver;
  private accumulator: number = 0;

  // Cached for iteration
  private bodiesArray: RigidBody[] = [];
  private collisionPairs: ICollisionPair[] = [];
  private activeContacts: Map<string, boolean> = new Map();

  constructor(config?: IPhysicsWorldConfig) {
    const defaultG = PHYSICS_DEFAULTS.gravity;
    let initialGravity: IVector3;
    if (config?.gravity) {
      const g = config.gravity as any;
      initialGravity = [g.x ?? g[0] ?? 0, g.y ?? g[1] ?? 0, g.z ?? g[2] ?? 0] as IVector3;
    } else {
      initialGravity = [...defaultG] as IVector3;
    }

    this.config = {
      gravity: initialGravity,
      fixedTimestep: config?.fixedTimestep ?? PHYSICS_DEFAULTS.fixedTimestep,
      maxSubsteps: config?.maxSubsteps ?? PHYSICS_DEFAULTS.maxSubsteps,
      solverIterations: config?.solverIterations ?? PHYSICS_DEFAULTS.solverIterations,
      allowSleep: config?.allowSleep ?? true,
      broadphase: config?.broadphase ?? 'aabb',
      contactSlop: config?.contactSlop ?? 0.01,
      contactPasses: config?.contactPasses ?? 0,
    };

    this.islandDetector = new IslandDetector();
    this.constraintSolver = new ConstraintSolver({
      iterations: this.config.solverIterations,
      baumgarte: 0.2,
      warmStarting: true,
      slop: 0.005,
    });
  }

  // ============================================================================
  // Configuration
  // ============================================================================

  public setGravity(gravity: IVector3): void {
    const g = gravity as any;
    this.config.gravity = [g.x ?? g[0] ?? 0, g.y ?? g[1] ?? 0, g.z ?? g[2] ?? 0] as IVector3;
  }

  public getGravity(): IVector3 {
    return [...this.config.gravity] as IVector3;
  }

  // ============================================================================
  // Body Management
  // ============================================================================

  public createBody(config: IRigidBodyConfig): string {
    if (this.bodies.has(config.id)) {
      throw new Error(`Body with id '${config.id}' already exists`);
    }

    const body = new RigidBody(config);
    this.bodies.set(config.id, body);
    this.bodiesArray.push(body);

    return body.id;
  }

  public removeBody(id: string): boolean {
    const body = this.bodies.get(id);
    if (!body) return false;

    // Remove associated constraints
    for (const [constraintId, constraint] of this.constraints) {
      if (constraint.bodyA === body || constraint.bodyB === body) {
        this.constraints.delete(constraintId);
      }
    }

    this.bodies.delete(id);
    this.bodiesArray = this.bodiesArray.filter((b) => b.id !== id);

    return true;
  }

  /** Of what a body lands on at once, these answer before the rest. Among themselves all keep their order. */
  public askFirst(ids: ReadonlySet<string>): void {
    this.bodiesArray.sort((a, b) => Number(ids.has(b.id)) - Number(ids.has(a.id)));
  }

  public getBody(id: string): IRigidBodyState | undefined {
    const body = this.bodies.get(id);
    return body?.getState();
  }

  public getAllBodies(): IRigidBodyState[] {
    return this.bodiesArray.map((b) => b.getState());
  }

  // ============================================================================
  // Body Manipulation
  // ============================================================================

  public setPosition(id: string, position: IVector3): void {
    const body = this.bodies.get(id);
    if (body) body.position = position;
  }

  public setRotation(id: string, rotation: IQuaternion): void {
    const body = this.bodies.get(id);
    if (body) body.rotation = rotation;
  }

  public setTransform(id: string, transform: ITransform): void {
    const body = this.bodies.get(id);
    if (body) body.setTransform(transform);
  }

  public setLinearVelocity(id: string, velocity: IVector3): void {
    const body = this.bodies.get(id);
    if (body) body.linearVelocity = velocity;
  }

  public setAngularVelocity(id: string, velocity: IVector3): void {
    const body = this.bodies.get(id);
    if (body) body.angularVelocity = velocity;
  }

  public applyForce(id: string, force: IVector3, worldPoint?: IVector3): void {
    const body = this.bodies.get(id);
    if (!body) return;

    if (worldPoint) {
      body.applyForceAtPoint(force, worldPoint);
    } else {
      body.applyForce(force);
    }
  }

  public applyImpulse(id: string, impulse: IVector3, worldPoint?: IVector3): void {
    const body = this.bodies.get(id);
    if (!body) return;

    if (worldPoint) {
      body.applyImpulseAtPoint(impulse, worldPoint);
    } else {
      body.applyImpulse(impulse);
    }
  }

  public applyTorque(id: string, torque: IVector3): void {
    const body = this.bodies.get(id);
    if (body) body.applyTorque(torque);
  }

  public applyTorqueImpulse(id: string, impulse: IVector3): void {
    const body = this.bodies.get(id);
    if (body) body.applyTorqueImpulse(impulse);
  }

  // ============================================================================
  // Constraint Management
  // ============================================================================

  public createConstraint(constraint: Constraint): string {
    if (this.constraints.has(constraint.id)) {
      throw new Error(`Constraint with id '${constraint.id}' already exists`);
    }

    const bodyA = this.bodies.get(constraint.bodyA);
    if (!bodyA) {
      throw new Error(`Body A '${constraint.bodyA}' not found`);
    }

    let bodyB: RigidBody | null = null;
    if (constraint.bodyB) {
      bodyB = this.bodies.get(constraint.bodyB) ?? null;
      if (!bodyB) {
        throw new Error(`Body B '${constraint.bodyB}' not found`);
      }
    }

    this.constraints.set(constraint.id, {
      config: constraint,
      bodyA,
      bodyB,
      enabled: true,
    });

    return constraint.id;
  }

  public removeConstraint(id: string): boolean {
    return this.constraints.delete(id);
  }

  public setConstraintEnabled(id: string, enabled: boolean): void {
    const constraint = this.constraints.get(id);
    if (constraint) constraint.enabled = enabled;
  }

  // ============================================================================
  // Simulation
  // ============================================================================

  public step(deltaTime: number): void {
    // Clear events
    this.collisionEvents = [];
    this.triggerEvents = [];

    // Fixed timestep with accumulator
    this.accumulator += deltaTime;
    let substeps = 0;

    while (this.accumulator >= this.config.fixedTimestep && substeps < this.config.maxSubsteps) {
      this.fixedStep(this.config.fixedTimestep);
      this.accumulator -= this.config.fixedTimestep;
      substeps++;
    }
  }

  private fixedStep(dt: number): void {
    // Integrate forces before contact generation so the collision solver sees
    // this step's gravity/forces and can cancel a resting body's normal
    // velocity before positions advance.
    for (const body of this.bodiesArray) {
      body.integrateForces(dt, this.config.gravity);
    }

    // Broadphase collision detection
    this.broadphase();

    // Narrowphase collision detection and generate contacts
    this.narrowphase();

    // Detect islands for sleeping
    if (this.config.allowSleep) {
      this.detectIslands();
    }

    // Clear forces after integration
    for (const body of this.bodiesArray) {
      body.clearForces();
    }

    // Solve constraints
    this.solveConstraints(dt);

    // Integrate velocities
    for (const body of this.bodiesArray) {
      body.integrateVelocities(dt);
    }

    // Update sleep state
    if (this.config.allowSleep) {
      for (const body of this.bodiesArray) {
        body.updateSleep(dt);
      }
    }
  }

  // ============================================================================
  // Collision Detection
  // ============================================================================

  private broadphase(): void {
    this.collisionPairs = [];

    // Nothing moves while pairs are looked for, so each body's bounds are worked out once.
    const bounds = this.bodiesArray.map((body) => this.getBodyAABB(body));

    // Simple O(n²) AABB check
    for (let i = 0; i < this.bodiesArray.length; i++) {
      const bodyA = this.bodiesArray[i];
      if (!bodyA.isActive) continue;

      const aabbA = bounds[i];

      for (let j = i + 1; j < this.bodiesArray.length; j++) {
        const bodyB = this.bodiesArray[j];
        if (!bodyB.isActive) continue;

        // Skip if both static
        if (bodyA.type === 'static' && bodyB.type === 'static') continue;

        // Check collision filter
        if (!bodyA.canCollideWith(bodyB)) continue;

        const aabbB = bounds[j];

        if (this.aabbOverlap(aabbA, aabbB)) {
          this.collisionPairs.push({ bodyA, bodyB });
        }
      }
    }
  }

  private narrowphase(): void {
    const newContacts = new Map<string, boolean>();
    const touches: Touch[] = [];

    for (const pair of this.collisionPairs) {
      const contactKey = this.getContactKey(pair.bodyA.id, pair.bodyB.id);
      const wasContacting = this.activeContacts.has(contactKey);

      // Narrowphase: sphere-sphere fast path or GJK/EPA for general convex pairs
      const collision = this.checkCollision(pair.bodyA, pair.bodyB);

      if (collision) {
        newContacts.set(contactKey, true);

        const eventType = wasContacting ? 'persist' : 'begin';
        this.collisionEvents.push({
          type: eventType,
          bodyA: pair.bodyA.id,
          bodyB: pair.bodyB.id,
          contacts: collision.contacts,
        });

        // Apply collision response
        if (this.config.contactPasses) touches.push(...this.touchesOf(pair.bodyA, pair.bodyB, collision.contacts));
        this.resolveCollision(pair.bodyA, pair.bodyB, collision);
      }
    }
    for (let i = 0; i < this.config.contactPasses; i++) for (const touch of touches) this.settle(touch);

    // Detect ended collisions
    for (const [key] of this.activeContacts) {
      if (!newContacts.has(key)) {
        const [idA, idB] = key.split('|');
        this.collisionEvents.push({
          type: 'end',
          bodyA: idA,
          bodyB: idB,
          contacts: [],
        });
      }
    }

    this.activeContacts = newContacts;
  }

  /**
   * The solid pieces of a body, each where it is now: itself, unless it is a compound. A piece turns
   * with the body; a turn of its own is not followed. Kept until the body moves.
   */
  private piecesOf(body: Piece): Required<Piece>[] {
    const { shape, position: whole, rotation, inverseMass } = body;
    const at = [...whole, ...rotation].join();
    const kept = piecesNow.get(shape);
    if (kept?.at === at) return kept.pieces;
    const each = shape.type === 'compound' ? shape.children : [{ shape, offset: [0, 0, 0] as IVector3 }];
    const pieces = each.map((one) => {
      const piece = { shape: one.shape, position: vec3Add(whole, rotateVector(one.offset, rotation)), rotation, inverseMass, whole };
      return { ...piece, box: this.getBodyAABB(piece) };
    });
    piecesNow.set(shape, { at, pieces });
    return pieces;
  }

  private checkCollision(
    bodyA: Piece,
    bodyB: Piece
  ): {
    contacts: Array<{ position: IVector3; normal: IVector3; penetration: number; impulse: number }>;
  } | null {
    if (bodyA.shape.type === 'compound' || bodyB.shape.type === 'compound') {
      // One contact speaks for the pair, the deepest: each would push the whole body out again.
      let deepest: ReturnType<typeof this.checkSphereSphere> = null;
      let deep = 0;
      for (const piece of this.piecesOf(bodyA)) {
        for (const other of this.piecesOf(bodyB)) {
          // Two pieces are never deeper in each other than their boxes are.
          const hit = shared(piece.box, other.box) > deep ? this.checkCollision(piece, other) : null;
          if (!hit || hit.contacts[0].penetration <= deep) continue;
          deepest = hit;
          deep = hit.contacts[0].penetration;
        }
      }
      return deepest;
    }

    // ---- Fast path: sphere-sphere (exact, avoids GJK overhead) ----
    if (bodyA.shape.type === 'sphere' && bodyB.shape.type === 'sphere') {
      return this.checkSphereSphere(bodyA, bodyB);
    }

    // Exact sphere-box path avoids GJK/EPA degeneracy at resting contact and
    // supports oriented boxes used by ramps and chutes.
    if (bodyA.shape.type === 'sphere' && bodyB.shape.type === 'box') {
      return this.checkSphereBox(bodyA, bodyB);
    }
    if (bodyA.shape.type === 'box' && bodyB.shape.type === 'sphere') {
      const collision = this.checkSphereBox(bodyB, bodyA);
      if (!collision) return null;
      for (const contact of collision.contacts) {
        contact.normal = vec3Negate(contact.normal);
      }
      return collision;
    }

    // Exact sphere-cylinder contact avoids the same resting-contact GJK/EPA
    // degeneracy as the sphere-box fast path. The cylinder query is evaluated
    // in body-local space, so arbitrary body rotation and x/y/z shape axes are
    // handled without approximating the cylinder as a box.
    if (bodyA.shape.type === 'sphere' && bodyB.shape.type === 'cylinder') {
      return this.checkSphereCylinder(bodyA, bodyB);
    }
    if (bodyA.shape.type === 'cylinder' && bodyB.shape.type === 'sphere') {
      const collision = this.checkSphereCylinder(bodyB, bodyA);
      if (!collision) return null;
      for (const contact of collision.contacts) {
        contact.normal = vec3Negate(contact.normal);
      }
      return collision;
    }

    // ---- GJK/EPA for all other convex shape pairs ----
    return this.checkGJKEPA(bodyA, bodyB);
  }

  /**
   * Optimized sphere-sphere collision (analytic, O(1)).
   */
  private checkSphereSphere(
    bodyA: Piece,
    bodyB: Piece
  ): {
    contacts: Array<{ position: IVector3; normal: IVector3; penetration: number; impulse: number }>;
  } | null {
    const posA = bodyA.position;
    const posB = bodyB.position;
    const radiusA = (bodyA.shape as { radius: number }).radius;
    const radiusB = (bodyB.shape as { radius: number }).radius;

    const dx = posB[0] - posA[0];
    const dy = posB[1] - posA[1];
    const dz = posB[2] - posA[2];
    const distSq = dx * dx + dy * dy + dz * dz;
    const radiusSum = radiusA + radiusB;

    if (distSq >= radiusSum * radiusSum) {
      return null;
    }

    const dist = Math.sqrt(distSq);
    const penetration = radiusSum - dist;

    const normal: IVector3 = dist > 0 ? [dx / dist, dy / dist, dz / dist] : [0, 1, 0];

    const contactPoint: IVector3 = [
      posA[0] + normal[0] * radiusA,
      posA[1] + normal[1] * radiusA,
      posA[2] + normal[2] * radiusA,
    ];

    return {
      contacts: [
        {
          position: contactPoint,
          normal,
          penetration,
          impulse: 0,
        },
      ],
    };
  }

  /**
   * Exact sphere versus oriented-box contact. The returned normal follows the
   * world convention and points from the sphere body toward the box body.
   */
  private checkSphereBox(
    sphereBody: Piece,
    boxBody: Piece
  ): {
    contacts: Array<{ position: IVector3; normal: IVector3; penetration: number; impulse: number }>;
  } | null {
    const spherePosition = sphereBody.position;
    const boxPosition = boxBody.position;
    const boxRotation = boxBody.rotation;
    const radius = (sphereBody.shape as { radius: number }).radius;
    const halfExtents = (boxBody.shape as { halfExtents: IVector3 }).halfExtents;

    const sphereLocal = inverseRotateVector(vec3Sub(spherePosition, boxPosition), boxRotation);
    const closestLocal: IVector3 = [
      Math.max(-halfExtents[0], Math.min(halfExtents[0], sphereLocal[0])),
      Math.max(-halfExtents[1], Math.min(halfExtents[1], sphereLocal[1])),
      Math.max(-halfExtents[2], Math.min(halfExtents[2], sphereLocal[2])),
    ];
    const sphereToClosestLocal = vec3Sub(closestLocal, sphereLocal);
    const distanceSquared = vec3LengthSq(sphereToClosestLocal);
    if (distanceSquared >= radius * radius) return null;

    let normalLocal: IVector3;
    let distance: number;
    let penetration: number;
    if (distanceSquared > 1e-20) {
      distance = Math.sqrt(distanceSquared);
      normalLocal = vec3Scale(sphereToClosestLocal, 1 / distance);
      penetration = radius - distance;
    } else {
      // Sphere centre is inside or exactly on the box. Pick the nearest face;
      // the correction convention needs a normal pointing into the box so
      // subtracting it pushes the sphere out through that face.
      const faceDistances = [
        halfExtents[0] - Math.abs(sphereLocal[0]),
        halfExtents[1] - Math.abs(sphereLocal[1]),
        halfExtents[2] - Math.abs(sphereLocal[2]),
      ];
      let axis = 0;
      if (faceDistances[1] < faceDistances[axis]) axis = 1;
      if (faceDistances[2] < faceDistances[axis]) axis = 2;
      const outwardSign = sphereLocal[axis] >= 0 ? 1 : -1;
      normalLocal = [0, 0, 0];
      normalLocal[axis] = -outwardSign;
      closestLocal[axis] = outwardSign * halfExtents[axis];
      distance = faceDistances[axis];
      penetration = radius + distance;
    }

    const normal = rotateVector(normalLocal, boxRotation);
    const closestWorld = vec3Add(boxPosition, rotateVector(closestLocal, boxRotation));
    return {
      contacts: [
        {
          position: closestWorld,
          normal,
          penetration,
          impulse: 0,
        },
      ],
    };
  }

  /**
   * Exact sphere versus finite oriented-cylinder contact. The returned normal
   * follows the world convention and points from the sphere body toward the
   * cylinder body.
   */
  private checkSphereCylinder(
    sphereBody: Piece,
    cylinderBody: Piece
  ): {
    contacts: Array<{ position: IVector3; normal: IVector3; penetration: number; impulse: number }>;
  } | null {
    const spherePosition = sphereBody.position;
    const cylinderPosition = cylinderBody.position;
    const cylinderRotation = cylinderBody.rotation;
    const sphereRadius = (sphereBody.shape as { radius: number }).radius;
    const cylinder = cylinderBody.shape as {
      radius: number;
      height: number;
      axis?: 'x' | 'y' | 'z';
    };
    const halfHeight = cylinder.height / 2;
    const axis = cylinder.axis ?? 'y';
    const axisIndex = axis === 'x' ? 0 : axis === 'z' ? 2 : 1;
    const axisDirection: IVector3 =
      axisIndex === 0 ? [1, 0, 0] : axisIndex === 2 ? [0, 0, 1] : [0, 1, 0];

    const sphereLocal = inverseRotateVector(
      vec3Sub(spherePosition, cylinderPosition),
      cylinderRotation
    );
    const axialCoordinate = sphereLocal[axisIndex];
    const radialLocal = vec3Sub(sphereLocal, vec3Scale(axisDirection, axialCoordinate));
    const radialDistance = vec3Length(radialLocal);
    const clampedAxial = Math.max(-halfHeight, Math.min(halfHeight, axialCoordinate));
    const closestRadial =
      radialDistance > cylinder.radius
        ? vec3Scale(radialLocal, cylinder.radius / radialDistance)
        : radialLocal;
    const closestLocal = vec3Add(closestRadial, vec3Scale(axisDirection, clampedAxial));
    const sphereToClosestLocal = vec3Sub(closestLocal, sphereLocal);
    const distanceSquared = vec3LengthSq(sphereToClosestLocal);
    if (distanceSquared >= sphereRadius * sphereRadius) return null;

    let normalLocal: IVector3;
    let penetration: number;
    if (distanceSquared > 1e-20) {
      const distance = Math.sqrt(distanceSquared);
      normalLocal = vec3Scale(sphereToClosestLocal, 1 / distance);
      penetration = sphereRadius - distance;
    } else {
      // The sphere centre is inside or exactly on the cylinder. Select the
      // nearest cylinder surface, then point the correction normal inward so
      // subtracting it pushes the sphere out through that surface.
      const sideDistance = cylinder.radius - radialDistance;
      const capDistance = halfHeight - Math.abs(axialCoordinate);
      if (capDistance <= sideDistance) {
        const outwardSign = axialCoordinate >= 0 ? 1 : -1;
        normalLocal = vec3Scale(axisDirection, -outwardSign);
        closestLocal[axisIndex] = outwardSign * halfHeight;
        penetration = sphereRadius + capDistance;
      } else {
        let outwardRadial: IVector3;
        if (radialDistance > 1e-10) {
          outwardRadial = vec3Scale(radialLocal, 1 / radialDistance);
        } else if (axisIndex === 0) {
          outwardRadial = [0, 1, 0];
        } else {
          outwardRadial = [1, 0, 0];
        }
        normalLocal = vec3Negate(outwardRadial);
        const surfaceRadial = vec3Scale(outwardRadial, cylinder.radius);
        closestLocal[0] = surfaceRadial[0] + axisDirection[0] * axialCoordinate;
        closestLocal[1] = surfaceRadial[1] + axisDirection[1] * axialCoordinate;
        closestLocal[2] = surfaceRadial[2] + axisDirection[2] * axialCoordinate;
        penetration = sphereRadius + sideDistance;
      }
    }

    const normal = rotateVector(normalLocal, cylinderRotation);
    const closestWorld = vec3Add(cylinderPosition, rotateVector(closestLocal, cylinderRotation));
    return {
      contacts: [
        {
          position: closestWorld,
          normal,
          penetration,
          impulse: 0,
        },
      ],
    };
  }

  /**
   * GJK/EPA narrowphase collision for arbitrary convex shape pairs.
   *
   * 1. Run GJK to determine overlap (boolean).
   * 2. If overlapping, run EPA to get contact normal + penetration depth.
   * 3. Compute an approximate contact point on the surface between the two shapes.
   */
  private checkGJKEPA(
    bodyA: Piece,
    bodyB: Piece
  ): {
    contacts: Array<{ position: IVector3; normal: IVector3; penetration: number; impulse: number }>;
  } | null {
    const posA = bodyA.position;
    const posB = bodyB.position;
    const rotA = bodyA.rotation;
    const rotB = bodyB.rotation;

    // Step 1: GJK intersection test (body orientations forwarded for correct box support)
    const gjkResult = gjk(bodyA.shape, posA, bodyB.shape, posB, rotA, rotB);

    if (!gjkResult.intersects) {
      return null;
    }

    // Step 2: EPA to find penetration depth and contact normal
    const epaResult = epa(gjkResult.simplex, bodyA.shape, posA, bodyB.shape, posB, rotA, rotB);

    // The normal from EPA points from A to B (direction to push B away from A).
    // Ensure the normal points from A toward B.
    const aToB = vec3Sub(posB, posA);
    let normal = epaResult.normal;
    if (vec3Dot(normal, aToB) < 0) {
      normal = vec3Negate(normal);
    }

    const penetration = epaResult.penetration;

    // Step 3: Approximate a stable contact point on the shared support plane.
    //
    // Averaging the raw support points is unstable when a support direction
    // is perpendicular to a flat face: components tied at zero select an
    // arbitrary corner. A box floor queried along +Y, for example, returns
    // its (+X,+Y,+Z) corner. That false tangential offset creates a huge
    // lever arm, diverts the normal impulse into angular velocity, and lets
    // otherwise valid GJK/EPA resting contacts tunnel through the floor.
    //
    // Preserve only the support points' scalar coordinates along the contact
    // normal. When only one body has inverse mass, anchor the tangential
    // coordinates at that movable body's centre; otherwise use the midpoint.
    // This keeps the existing one-point manifold approximation while removing
    // the arbitrary support-corner torque.
    const supportA = shapeSupport(bodyA.shape, posA, normal, rotA);
    const supportB = shapeSupport(bodyB.shape, posB, vec3Negate(normal), rotB);
    const supportPlane = (vec3Dot(supportA, normal) + vec3Dot(supportB, normal)) / 2;
    const tangentialAnchor: IVector3 =
      bodyA.inverseMass === 0 && bodyB.inverseMass > 0
        ? (bodyB.whole ?? posB)
        : bodyB.inverseMass === 0 && bodyA.inverseMass > 0
          ? (bodyA.whole ?? posA)
          : vec3Scale(vec3Add(posA, posB), 0.5);
    const contactPoint = vec3Add(
      tangentialAnchor,
      vec3Scale(normal, supportPlane - vec3Dot(tangentialAnchor, normal))
    );

    return {
      contacts: [
        {
          position: contactPoint,
          normal,
          penetration,
          impulse: 0,
        },
      ],
    };
  }

  /**
   * Compute the world-space effective inverse inertia scalar along an axis.
   *
   * The local inverse inertia tensor is diagonal (invI[0], invI[1], invI[2]).
   * To evaluate the angular contribution to the impulse denominator we need:
   *
   *   angularTerm = ((I_world^-1 * (r × n)) × r) · n
   *
   * where I_world^-1 = R * diag(invI) * R^T.
   *
   * @param invI    Diagonal inverse inertia in body-local space.
   * @param q       Body orientation quaternion [qx, qy, qz, qw].
   * @param r       Lever arm: contactPoint − bodyPosition (world space).
   * @param n       Contact normal (world space).
   */
  private angularImpulseDenominator(
    invI: IVector3,
    q: IQuaternion,
    r: IVector3,
    n: IVector3
  ): number {
    // Build rotation matrix from quaternion
    const qx = q[0],
      qy = q[1],
      qz = q[2],
      qw = q[3];
    const r00 = 1 - 2 * (qy * qy + qz * qz);
    const r01 = 2 * (qx * qy - qz * qw);
    const r02 = 2 * (qx * qz + qy * qw);
    const r10 = 2 * (qx * qy + qz * qw);
    const r11 = 1 - 2 * (qx * qx + qz * qz);
    const r12 = 2 * (qy * qz - qx * qw);
    const r20 = 2 * (qx * qz - qy * qw);
    const r21 = 2 * (qy * qz + qx * qw);
    const r22 = 1 - 2 * (qx * qx + qy * qy);

    // rCrossN = r × n  (world space)
    const cx = r[1] * n[2] - r[2] * n[1];
    const cy = r[2] * n[0] - r[0] * n[2];
    const cz = r[0] * n[1] - r[1] * n[0];

    // Transform rCrossN into body-local space: local = R^T * world
    const lx = r00 * cx + r10 * cy + r20 * cz;
    const ly = r01 * cx + r11 * cy + r21 * cz;
    const lz = r02 * cx + r12 * cy + r22 * cz;

    // Apply diagonal I^-1 in local space
    const ilx = invI[0] * lx;
    const ily = invI[1] * ly;
    const ilz = invI[2] * lz;

    // Transform back to world space: world = R * local
    const wx = r00 * ilx + r01 * ily + r02 * ilz;
    const wy = r10 * ilx + r11 * ily + r12 * ilz;
    const wz = r20 * ilx + r21 * ily + r22 * ilz;

    // (I_world^-1 * (r × n)) × r
    const tx = wy * r[2] - wz * r[1];
    const ty = wz * r[0] - wx * r[2];
    const tz = wx * r[1] - wy * r[0];

    // Dot with n
    return tx * n[0] + ty * n[1] + tz * n[2];
  }

  private touchesOf(a: RigidBody, b: RigidBody, contacts: Array<{ normal: IVector3; impulse: number }>): Touch[] {
    const round = (body: RigidBody) => (body.shape.type === 'sphere' ? body.shape.radius : 0);
    return contacts.map((contact) => {
      const arms: Touch['arms'] = [vec3Scale(contact.normal, round(a)), vec3Scale(contact.normal, -round(b))];
      const near = vec3Dot(slipOf(a, b, arms), contact.normal);
      return {
        a,
        b,
        contact,
        arms,
        parts: near < -0.5 ? -near * restitutionOf(a.material, b.material) : 0,
        friction: Math.min(a.material.friction, b.material.friction),
        held: [0, 0, 0],
      };
    });
  }

  /** They are kept from going into each other, and from slipping, by what is still wanting of that. */
  private settle({ a, b, contact, arms, parts, friction, held }: Touch): void {
    const { normal } = contact;
    const light = a.inverseMass + b.inverseMass;
    if (!light) return;
    const push = (by: IVector3) => {
      a.applySolverImpulse(vec3Negate(by));
      b.applySolverImpulse(by);
      if (a.shape.type === 'sphere') a.applySolverTorqueImpulse(vec3Cross(arms[0], vec3Negate(by)));
      if (b.shape.type === 'sphere') b.applySolverTorqueImpulse(vec3Cross(arms[1], by));
    };
    const more = Math.max(-contact.impulse, (parts - vec3Dot(slipOf(a, b, arms), normal)) / light);
    contact.impulse += more;
    push(vec3Scale(normal, more));
    const slip = slipOf(a, b, arms);
    const along = vec3Sub(slip, vec3Scale(normal, vec3Dot(slip, normal)));
    // A full ball gives way by turning as well, two and a half times as easily as by going.
    const gives = a.inverseMass * (a.shape.type === 'sphere' ? 3.5 : 1) + b.inverseMass * (b.shape.type === 'sphere' ? 3.5 : 1);
    const wants = vec3Sub(held, vec3Scale(along, 1 / gives));
    const size = Math.sqrt(vec3Dot(wants, wants));
    const most = friction * contact.impulse;
    const now = size > most ? vec3Scale(wants, most / size) : wants;
    push(vec3Sub(now, held));
    [held[0], held[1], held[2]] = now;
  }

  /**
   * Resolve a collision between two bodies using the standard contact impulse
   * with both linear and angular (rotational) terms.
   *
   * Impulse magnitude (Mirtich 1994 / Baumgarte):
   *
   *   j = -(1+e) * vRel·n
   *       ─────────────────────────────────────────────────────────────
   *       invMassA + invMassB
   *         + (I_A^-1*(rA×n))×rA·n
   *         + (I_B^-1*(rB×n))×rB·n
   *
   * Angular velocity deltas:
   *   dωA = -I_A^-1 * (rA × j*n)
   *   dωB = +I_B^-1 * (rB × j*n)
   */
  private resolveCollision(
    bodyA: RigidBody,
    bodyB: RigidBody,
    collision: {
      contacts: Array<{
        position: IVector3;
        normal: IVector3;
        penetration: number;
        impulse: number;
      }>;
    }
  ): void {
    for (const contact of collision.contacts) {
      const normal = contact.normal;

      // Lever arms from each body's centre to the contact point
      const posA = bodyA.position;
      const posB = bodyB.position;
      const contactPt = contact.position;
      const rA: IVector3 = [contactPt[0] - posA[0], contactPt[1] - posA[1], contactPt[2] - posA[2]];
      const rB: IVector3 = [contactPt[0] - posB[0], contactPt[1] - posB[1], contactPt[2] - posB[2]];

      // Relative velocity at contact point (including angular contribution)
      // v_contact = v_linear + ω × r
      const wA = bodyA.angularVelocity;
      const wB = bodyB.angularVelocity;

      const vA: IVector3 = [
        bodyA.linearVelocity[0] + (wA[1] * rA[2] - wA[2] * rA[1]),
        bodyA.linearVelocity[1] + (wA[2] * rA[0] - wA[0] * rA[2]),
        bodyA.linearVelocity[2] + (wA[0] * rA[1] - wA[1] * rA[0]),
      ];
      const vB: IVector3 = [
        bodyB.linearVelocity[0] + (wB[1] * rB[2] - wB[2] * rB[1]),
        bodyB.linearVelocity[1] + (wB[2] * rB[0] - wB[0] * rB[2]),
        bodyB.linearVelocity[2] + (wB[0] * rB[1] - wB[1] * rB[0]),
      ];

      const relVel: IVector3 = [vB[0] - vA[0], vB[1] - vA[1], vB[2] - vA[2]];
      const normalVelocity = relVel[0] * normal[0] + relVel[1] * normal[1] + relVel[2] * normal[2];

      // Don't resolve if separating
      if (normalVelocity > 0) continue;

      // Suppress micro-bounces at resting-contact speeds while preserving
      // authored restitution for visible impacts.
      const restitution =
        Math.abs(normalVelocity) < 0.5
          ? 0
          : restitutionOf(bodyA.material, bodyB.material);

      // Denominator: linear terms + rotational terms for each body
      const invMassSum = bodyA.inverseMass + bodyB.inverseMass;
      const angTermA =
        bodyA.type === 'dynamic'
          ? this.angularImpulseDenominator(bodyA.inverseInertia, bodyA.rotation, rA, normal)
          : 0;
      const angTermB =
        bodyB.type === 'dynamic'
          ? this.angularImpulseDenominator(bodyB.inverseInertia, bodyB.rotation, rB, normal)
          : 0;

      const denom = invMassSum + angTermA + angTermB;
      if (denom === 0) continue;

      const impulseMag = (-(1 + restitution) * normalVelocity) / denom;

      // Apply linear impulse
      const jn: IVector3 = [normal[0] * impulseMag, normal[1] * impulseMag, normal[2] * impulseMag];
      bodyA.applySolverImpulse([-jn[0], -jn[1], -jn[2]]);
      bodyB.applySolverImpulse(jn);

      // Apply angular impulse: dω = I^-1 * (r × j*n)
      // applyTorqueImpulse already applies the I^-1 scaling internally
      if (bodyA.type === 'dynamic') {
        const torqueA: IVector3 = [
          rA[1] * jn[2] - rA[2] * jn[1],
          rA[2] * jn[0] - rA[0] * jn[2],
          rA[0] * jn[1] - rA[1] * jn[0],
        ];
        bodyA.applySolverTorqueImpulse([-torqueA[0], -torqueA[1], -torqueA[2]]);
      }
      if (bodyB.type === 'dynamic') {
        const torqueB: IVector3 = [
          rB[1] * jn[2] - rB[2] * jn[1],
          rB[2] * jn[0] - rB[0] * jn[2],
          rB[0] * jn[1] - rB[1] * jn[0],
        ];
        bodyB.applySolverTorqueImpulse(torqueB);
      }

      // Position correction (penetration resolution) — mass-weighted
      const percent = 0.8;
      const slop = this.config.contactSlop;
      const totalInvMass = bodyA.inverseMass + bodyB.inverseMass;
      if (totalInvMass > 0) {
        const correctionMag = (Math.max(contact.penetration - slop, 0) / totalInvMass) * percent;

        if (bodyA.type === 'dynamic') {
          bodyA.setSolverPosition([
            posA[0] - normal[0] * correctionMag * bodyA.inverseMass,
            posA[1] - normal[1] * correctionMag * bodyA.inverseMass,
            posA[2] - normal[2] * correctionMag * bodyA.inverseMass,
          ]);
        }
        if (bodyB.type === 'dynamic') {
          const posB2 = bodyB.position;
          bodyB.setSolverPosition([
            posB2[0] + normal[0] * correctionMag * bodyB.inverseMass,
            posB2[1] + normal[1] * correctionMag * bodyB.inverseMass,
            posB2[2] + normal[2] * correctionMag * bodyB.inverseMass,
          ]);
        }
      }

      // Store impulse
      contact.impulse = impulseMag;
    }
  }

  // ============================================================================
  // Constraints
  // ============================================================================

  /**
   * Build an IRigidBodyState snapshot for a RigidBody, enriched with the
   * invMass and invInertia fields that ConstraintSolver.addConstraint needs.
   */
  private toConstraintState(body: RigidBody): IRigidBodyState {
    return {
      ...body.getState(),
      type: body.type,
      mass: body.mass,
      invMass: body.inverseMass,
      invInertia: body.inverseInertia,
    };
  }

  /**
   * Solve all constraints for one timestep.
   *
   * - 'distance' constraints: fast positional correction path (unchanged).
   * - All other types (hinge, ball, spring, slider, cone, generic6dof):
   *   delegated to ConstraintSolver for full sequential-impulse solving with
   *   warm-starting.  The solver's velocity deltas are applied back to each
   *   affected RigidBody via applyImpulse / applyTorqueImpulse.
   *
   * Follow-up note: 'slider', 'cone', 'generic6dof', 'spring', and 'fixed'
   * are wired via ConstraintSolver here but not individually test-covered in
   * this pass. Hinge and ball-socket are the primary use cases. For a full
   * constraint test suite see registration_snippets.
   */
  private solveConstraints(dt: number): void {
    // ---- Fast path: distance constraints (position-level XPBD-style) ----
    for (let iter = 0; iter < this.config.solverIterations; iter++) {
      for (const [, constraint] of this.constraints) {
        if (!constraint.enabled || constraint.config.type !== 'distance') continue;
        this.solveDistanceConstraint(constraint);
      }
    }

    // ---- Velocity-level path: all non-distance types via ConstraintSolver ----
    this.constraintSolver.clear();

    for (const [, inst] of this.constraints) {
      if (!inst.enabled) continue;
      if (inst.config.type === 'distance') continue;

      const stateA = this.toConstraintState(inst.bodyA);
      const stateB = inst.bodyB ? this.toConstraintState(inst.bodyB) : null;
      this.constraintSolver.addConstraint(inst.config, stateA, stateB);
    }

    const deltas = this.constraintSolver.solve(dt);

    // Apply velocity deltas produced by the impulse solver back onto the RigidBody objects
    for (const [id, delta] of deltas) {
      const body = this.bodies.get(id);
      if (!body || body.type !== 'dynamic') continue;

      // Convert velocity delta to an equivalent impulse (Δv = J/m → J = m·Δv)
      // but applyImpulse already divides by mass, so pass mass-scaled values.
      const m = body.mass;
      if (m > 0) {
        body.applySolverImpulse([
          delta.linearVelocity[0] * m,
          delta.linearVelocity[1] * m,
          delta.linearVelocity[2] * m,
        ]);
      }

      // Angular velocity delta: dω = I^-1 · τ → apply directly
      // applyTorqueImpulse(τ) does ω += τ * I^-1, so we need to pass I * dω
      // Since I^-1 * (I * dω) = dω, pass inverseInertia-scaled values back.
      // Simpler: directly mutate via the public setter if body exposes it —
      // instead use applyTorqueImpulse with the inertia-cancelled form.
      // The delta.angularVelocity is already a velocity (not torque), so:
      // We need to apply it as: angVel += delta. applyTorqueImpulse(τ) = angVel += τ*I^-1.
      // To achieve angVel += dω we need τ = dω / I^-1 = dω * I.
      // The inertia tensor (diagonal) = 1 / inverseInertia.
      const invI = body.inverseInertia;
      body.applySolverTorqueImpulse([
        invI[0] > 0 ? delta.angularVelocity[0] / invI[0] : 0,
        invI[1] > 0 ? delta.angularVelocity[1] / invI[1] : 0,
        invI[2] > 0 ? delta.angularVelocity[2] / invI[2] : 0,
      ]);
    }
  }

  private solveDistanceConstraint(constraint: IConstraintInstance): void {
    const { config, bodyA, bodyB } = constraint;
    if (!bodyB || config.type !== 'distance') return;

    const posA = bodyA.position;
    const posB = bodyB.position;

    const dx = posB[0] - posA[0];
    const dy = posB[1] - posA[1];
    const dz = posB[2] - posA[2];
    const currentDist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (currentDist === 0) return;

    const diff = (currentDist - config.distance) / currentDist;
    const correction: IVector3 = [dx * diff * 0.5, dy * diff * 0.5, dz * diff * 0.5];

    if (bodyA.type === 'dynamic') {
      bodyA.setSolverPosition([
        posA[0] + correction[0],
        posA[1] + correction[1],
        posA[2] + correction[2],
      ]);
    }

    if (bodyB.type === 'dynamic') {
      bodyB.setSolverPosition([
        posB[0] - correction[0],
        posB[1] - correction[1],
        posB[2] - correction[2],
      ]);
    }
  }

  // ============================================================================
  // Island Detection
  // ============================================================================

  private detectIslands(): void {
    this.islandDetector.reset();

    // Add active dynamic bodies
    for (const body of this.bodiesArray) {
      if (body.type === 'dynamic' && body.isActive) {
        this.islandDetector.addBody(body.id);
      }
    }

    // Add connections from contacts
    for (const [contactKey] of this.activeContacts) {
      const [idA, idB] = contactKey.split('|');
      const bodyA = this.bodies.get(idA);
      const bodyB = this.bodies.get(idB);

      if (bodyA?.type === 'dynamic' && bodyB?.type === 'dynamic') {
        this.islandDetector.addConnection(idA, idB);
      }
    }

    // Detect islands; result is available for future sleeping/activation use.
    // Wiring island output into per-island sleep/activation requires coupling
    // with the PhysicsActivation state-machine and is deferred — see
    // registration_snippets for the follow-up scope.
    this.islandDetector.detectIslands();
  }

  // ============================================================================
  // Events
  // ============================================================================

  public getContacts(): ICollisionEvent[] {
    return this.collisionEvents;
  }

  public getTriggers(): ITriggerEvent[] {
    return this.triggerEvents;
  }

  // ============================================================================
  // Spatial Queries
  // ============================================================================

  public raycast(ray: IRay, options?: IRaycastOptions): IRaycastHit[] {
    const hits: IRaycastHit[] = [];
    const maxDistance = ray.maxDistance ?? Infinity;

    for (const body of this.bodiesArray) {
      if (!body.isActive) continue;
      if (options?.excludeBodies?.includes(body.id)) continue;
      if (options?.filter && !this.filterMatches(body.filter, options.filter)) continue;

      const hit = this.raycastBody(ray, body, maxDistance);
      if (hit) {
        hits.push(hit);
      }
    }

    // Sort by distance
    hits.sort((a, b) => a.distance - b.distance);

    if (options?.closestOnly && hits.length > 0) {
      return [hits[0]];
    }

    return hits;
  }

  public raycastClosest(ray: IRay, options?: IRaycastOptions): IRaycastHit | null {
    const hits = this.raycast(ray, { ...options, closestOnly: true });
    return hits.length > 0 ? hits[0] : null;
  }

  private raycastBody(ray: IRay, body: RigidBody, maxDistance: number): IRaycastHit | null {
    const aabb = this.getBodyAABB(body);

    // Ray-AABB intersection
    let tmin = 0;
    let tmax = maxDistance;

    const invDirX = ray.direction[0] !== 0 ? 1 / ray.direction[0] : Infinity;
    const invDirY = ray.direction[1] !== 0 ? 1 / ray.direction[1] : Infinity;
    const invDirZ = ray.direction[2] !== 0 ? 1 / ray.direction[2] : Infinity;

    // X axis
    let t1 = (aabb.min[0] - ray.origin[0]) * invDirX;
    let t2 = (aabb.max[0] - ray.origin[0]) * invDirX;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;

    // Y axis
    t1 = (aabb.min[1] - ray.origin[1]) * invDirY;
    t2 = (aabb.max[1] - ray.origin[1]) * invDirY;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;

    // Z axis
    t1 = (aabb.min[2] - ray.origin[2]) * invDirZ;
    t2 = (aabb.max[2] - ray.origin[2]) * invDirZ;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;

    // Calculate hit point
    const distance = tmin >= 0 ? tmin : tmax;
    if (distance < 0 || distance > maxDistance) return null;

    const point: IVector3 = [
      ray.origin[0] + ray.direction[0] * distance,
      ray.origin[1] + ray.direction[1] * distance,
      ray.origin[2] + ray.direction[2] * distance,
    ];

    // Approximate normal (from AABB face)
    const normal = this.calculateAABBHitNormal(point, body.position, aabb);

    return {
      bodyId: body.id,
      point,
      normal,
      distance,
      fraction: distance / maxDistance,
    };
  }

  private calculateAABBHitNormal(point: IVector3, center: IVector3, aabb: IAABB): IVector3 {
    const epsilon = 0.001;

    if (Math.abs(point[0] - aabb.min[0]) < epsilon) return [-1, 0, 0];
    if (Math.abs(point[0] - aabb.max[0]) < epsilon) return [1, 0, 0];
    if (Math.abs(point[1] - aabb.min[1]) < epsilon) return [0, -1, 0];
    if (Math.abs(point[1] - aabb.max[1]) < epsilon) return [0, 1, 0];
    if (Math.abs(point[2] - aabb.min[2]) < epsilon) return [0, 0, -1];
    if (Math.abs(point[2] - aabb.max[2]) < epsilon) return [0, 0, 1];

    // Default: direction from center to point
    const dx = point[0] - center[0];
    const dy = point[1] - center[1];
    const dz = point[2] - center[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return len > 0 ? [dx / len, dy / len, dz / len] : [0, 1, 0];
  }

  public sphereOverlap(
    center: IVector3,
    radius: number,
    filter?: ICollisionFilter
  ): IOverlapResult[] {
    const results: IOverlapResult[] = [];

    for (const body of this.bodiesArray) {
      if (!body.isActive) continue;
      if (filter && !this.filterMatches(body.filter, filter)) continue;

      const aabb = this.getBodyAABB(body);

      // Find closest point on AABB to sphere center
      const closest: IVector3 = [
        Math.max(aabb.min[0], Math.min(center[0], aabb.max[0])),
        Math.max(aabb.min[1], Math.min(center[1], aabb.max[1])),
        Math.max(aabb.min[2], Math.min(center[2], aabb.max[2])),
      ];

      const dx = center[0] - closest[0];
      const dy = center[1] - closest[1];
      const dz = center[2] - closest[2];
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        results.push({
          bodyId: body.id,
          penetration: radius - dist,
          direction: dist > 0 ? [dx / dist, dy / dist, dz / dist] : [0, 1, 0],
        });
      }
    }

    return results;
  }

  public boxOverlap(
    center: IVector3,
    halfExtents: IVector3,
    _rotation?: IQuaternion,
    filter?: ICollisionFilter
  ): IOverlapResult[] {
    const results: IOverlapResult[] = [];

    const queryAABB: IAABB = {
      min: [center[0] - halfExtents[0], center[1] - halfExtents[1], center[2] - halfExtents[2]],
      max: [center[0] + halfExtents[0], center[1] + halfExtents[1], center[2] + halfExtents[2]],
    };

    for (const body of this.bodiesArray) {
      if (!body.isActive) continue;
      if (filter && !this.filterMatches(body.filter, filter)) continue;

      const bodyAABB = this.getBodyAABB(body);

      if (this.aabbOverlap(queryAABB, bodyAABB)) {
        // Calculate penetration
        const overlapX = Math.min(
          queryAABB.max[0] - bodyAABB.min[0],
          bodyAABB.max[0] - queryAABB.min[0]
        );
        const overlapY = Math.min(
          queryAABB.max[1] - bodyAABB.min[1],
          bodyAABB.max[1] - queryAABB.min[1]
        );
        const overlapZ = Math.min(
          queryAABB.max[2] - bodyAABB.min[2],
          bodyAABB.max[2] - queryAABB.min[2]
        );
        const penetration = Math.min(overlapX, overlapY, overlapZ);

        const dx = body.position[0] - center[0];
        const dy = body.position[1] - center[1];
        const dz = body.position[2] - center[2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);

        results.push({
          bodyId: body.id,
          penetration,
          direction: len > 0 ? [dx / len, dy / len, dz / len] : [0, 1, 0],
        });
      }
    }

    return results;
  }

  // ============================================================================
  // Helpers
  // ============================================================================

  /**
   * Compute the axis-aligned bounding box for a body in world space.
   *
   * For box shapes the local half-extents are rotated into world space via the
   * body's orientation quaternion q.  The rotation matrix R derived from q gives
   * the world-space half-extent on each axis as:
   *
   *   e_world[i] = Σ_j |R[i][j]| * e_local[j]
   *
   * This is the standard tight AABB formula for an oriented box.  Spheres are
   * symmetric so orientation has no effect.  Capsules are treated as spheres
   * around the full swept segment (conservative, axis-independent; capsules
   * do not yet account for orientation -- pre-existing, out of scope here).
   * Cylinders use the tight oriented-cylinder formula documented on their
   * case below.
   */
  private getBodyAABB(body: Piece): IAABB {
    if (body.shape.type === 'compound') {
      const boxes = this.piecesOf(body).map(({ box }) => box);
      const most = (of: (...n: number[]) => number, end: 'min' | 'max') =>
        [0, 1, 2].map((k) => of(...boxes.map((box) => box[end][k]))) as IVector3;
      return { min: most(Math.min, 'min'), max: most(Math.max, 'max') };
    }
    const pos = body.position;
    let halfExtents: IVector3;

    switch (body.shape.type) {
      case 'box': {
        // Rotate box half-extents by the body's orientation quaternion.
        // R[i][j] from quaternion q = [qx, qy, qz, qw]:
        const q = body.rotation; // [qx, qy, qz, qw]
        const qx = q[0],
          qy = q[1],
          qz = q[2],
          qw = q[3];
        const he = body.shape.halfExtents;
        const hx = he[0],
          hy = he[1],
          hz = he[2];

        // Rotation matrix columns (world-space axes expressed in local frame):
        //   R = [[1-2(qy²+qz²), 2(qxqy-qzqw), 2(qxqz+qywq)],
        //        [2(qxqy+qzqw), 1-2(qx²+qz²), 2(qyqz-qxqw)],
        //        [2(qxqz-qywq), 2(qyqz+qxqw), 1-2(qx²+qy²)]]
        const r00 = 1 - 2 * (qy * qy + qz * qz);
        const r10 = 2 * (qx * qy + qz * qw);
        const r20 = 2 * (qx * qz - qy * qw);

        const r01 = 2 * (qx * qy - qz * qw);
        const r11 = 1 - 2 * (qx * qx + qz * qz);
        const r21 = 2 * (qy * qz + qx * qw);

        const r02 = 2 * (qx * qz + qy * qw);
        const r12 = 2 * (qy * qz - qx * qw);
        const r22 = 1 - 2 * (qx * qx + qy * qy);

        // World-space AABB half-extent on each axis = Σ_j |R[i][j]| * e_local[j]
        halfExtents = [
          Math.abs(r00) * hx + Math.abs(r01) * hy + Math.abs(r02) * hz,
          Math.abs(r10) * hx + Math.abs(r11) * hy + Math.abs(r12) * hz,
          Math.abs(r20) * hx + Math.abs(r21) * hy + Math.abs(r22) * hz,
        ];
        break;
      }
      case 'sphere':
        halfExtents = [body.shape.radius, body.shape.radius, body.shape.radius];
        break;
      case 'capsule':
        halfExtents = [
          body.shape.radius,
          body.shape.height / 2 + body.shape.radius,
          body.shape.radius,
        ];
        break;
      case 'cylinder': {
        // Tight world-space AABB for an oriented cylinder.
        //
        // Let h = height/2, r = radius, and A = R * a be the cylinder's local
        // unit axis `a` (from shape.axis, default 'y') rotated into world
        // space by the body's orientation quaternion. The cylinder boundary
        // (lateral tube; the flat end-caps contribute nothing beyond the
        // tube's t=±h extremes since a linear functional over a disk is
        // maximized on its boundary) parametrizes as p(t,theta) = t*A +
        // r*(cos(theta)*U + sin(theta)*V) for an orthonormal basis {A,U,V}.
        // Projecting onto world axis e_i and maximizing independently over
        // t and theta gives:
        //   halfExtent[i] = h*|A_i| + r*sqrt(max(0, 1 - A_i^2))
        // (the (U_i^2 + V_i^2) = 1 - A_i^2 identity follows from {A,U,V}
        // being an orthonormal basis for e_i). The max(0, ...) clamp guards
        // against floating-point roundoff near axis alignment.
        const h = body.shape.height / 2;
        const r = body.shape.radius;
        const axis = body.shape.axis ?? 'y';
        let localAxis: IVector3;
        if (axis === 'x') localAxis = [1, 0, 0];
        else if (axis === 'z') localAxis = [0, 0, 1];
        else localAxis = [0, 1, 0];

        const A = rotateVector(localAxis, body.rotation);

        halfExtents = [
          h * Math.abs(A[0]) + r * Math.sqrt(Math.max(0, 1 - A[0] * A[0])),
          h * Math.abs(A[1]) + r * Math.sqrt(Math.max(0, 1 - A[1] * A[1])),
          h * Math.abs(A[2]) + r * Math.sqrt(Math.max(0, 1 - A[2] * A[2])),
        ];
        break;
      }
      case 'cone':
        // shapeSupport keeps a cone upright whatever the body's rotation, so its bounds do too.
        halfExtents = [body.shape.radius, body.shape.height / 2, body.shape.radius];
        break;
      case 'convex': {
        // The points shapeSupport reads. They need not sit evenly about the body's centre, so these
        // bounds are returned as they are. Turned, the box round them is turned, and that has a box.
        let { min, max } = convexBounds(body.shape.vertices);
        if (isTurned(body.rotation)) {
          const middle = rotateVector(vec3Scale(vec3Add(min, max), 0.5), body.rotation);
          const half = vec3Scale(vec3Sub(max, min), 0.5);
          const sides = ([[half[0], 0, 0], [0, half[1], 0], [0, 0, half[2]]] as IVector3[]).map((side) => rotateVector(side, body.rotation));
          const wide = [0, 1, 2].map((i) => sides.reduce((sum, side) => sum + Math.abs(side[i]), 0)) as IVector3;
          [min, max] = [vec3Sub(middle, wide), vec3Add(middle, wide)];
        }
        return {
          min: [pos[0] + min[0], pos[1] + min[1], pos[2] + min[2]],
          max: [pos[0] + max[0], pos[1] + max[1], pos[2] + max[2]],
        };
      }
      default:
        halfExtents = [1, 1, 1];
    }

    return {
      min: [pos[0] - halfExtents[0], pos[1] - halfExtents[1], pos[2] - halfExtents[2]],
      max: [pos[0] + halfExtents[0], pos[1] + halfExtents[1], pos[2] + halfExtents[2]],
    };
  }

  private aabbOverlap(a: IAABB, b: IAABB): boolean {
    return (
      a.min[0] <= b.max[0] &&
      a.max[0] >= b.min[0] &&
      a.min[1] <= b.max[1] &&
      a.max[1] >= b.min[1] &&
      a.min[2] <= b.max[2] &&
      a.max[2] >= b.min[2]
    );
  }

  private getContactKey(idA: string, idB: string): string {
    return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
  }

  private filterMatches(bodyFilter: ICollisionFilter, queryFilter: ICollisionFilter): boolean {
    return (bodyFilter.group & queryFilter.mask) !== 0;
  }

  // ============================================================================
  // Cleanup
  // ============================================================================

  public dispose(): void {
    this.bodies.clear();
    this.constraints.clear();
    this.bodiesArray = [];
    this.collisionPairs = [];
    this.collisionEvents = [];
    this.triggerEvents = [];
    this.activeContacts.clear();
  }
}

/**
 * Create a physics world
 */
export function createPhysicsWorld(config?: IPhysicsWorldConfig): IPhysicsWorld {
  return new PhysicsWorldImpl(config);
}
