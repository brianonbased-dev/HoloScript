/**
 * The starter's scene checker.
 * ────────────────────────────
 * Reads src/scene.holo with HoloScript's own parser and checks it against what
 * this starter really runs (starter/vocabulary.js) and against HoloScript
 * core's value checks. A scene passes only if everything in it will actually
 * work on screen. Used by `npm run validate`, by the dev server, and by
 * `npm run build`, so a scene that would only look right never ships.
 *
 * `core` is passed in (see scripts/validate-scene.mjs) so this file has no
 * install-time dependencies and can be tested on its own:
 *   { parseHolo, isKnownTrait?, ConfabulationValidator? }
 */
import {
  STARTER_TRAITS,
  TOGGLEABLE_TRAITS,
  LIGHT_AND_TEXT_TYPES,
  GEOMETRY_PROPERTIES,
  PROPERTY_RULES,
  STARTER_EVENTS,
  STARTER_FUNCTIONS,
} from './vocabulary.js';

const TOP_LEVEL_KEYS = new Set(['type', 'name', 'objects', 'logic', 'loc']);
const OBJECT_KEYS = new Set(['type', 'name', 'properties', 'traits', 'directives', 'loc']);
// Core's checks that this file already makes, more strictly, in plain words.
const CORE_CODES_HANDLED_HERE = new Set(['CONFAB_UNKNOWN_TRAIT', 'CONFAB_UNKNOWN_PROPERTY']);
const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * @returns {{ ok: boolean, errors: Problem[], warnings: Problem[], scene: object | null }}
 * where Problem is { line?: number, message: string }.
 */
export function checkScene(source, core) {
  const errors = [];
  const warnings = [];
  const handledKeys = new Set();
  const refusedTraits = new Set();
  const misplacedHandlers = new Set();
  let showedLogicExample = false;

  const fail = (message, node, key) => {
    errors.push(problem(message, node));
    if (key) handledKeys.add(key);
  };
  const warn = (message, node) => warnings.push(problem(message, node));

  // ─── 1. Parse with HoloScript's own parser ─────────────────
  let result;
  try {
    result = core.parseHolo(source);
  } catch (err) {
    fail(`The HoloScript parser stopped on this file: ${messageOf(err)}`);
    return done();
  }
  const parseErrors = (result && result.errors) || [];
  if (!result || result.success === false || parseErrors.length > 0) {
    for (const e of parseErrors) errors.push(problem(messageOf(e), e));
    if (errors.length === 0) fail('The HoloScript parser could not read this file.');
    return done();
  }
  for (const w of result.warnings || []) {
    // HS1006 (unknown trait) is reported below as an error, with a suggestion.
    if (w && w.code === 'HS1006') continue;
    warnings.push(problem(messageOf(w), w));
  }

  const ast = result.ast;
  if (!ast || ast.type !== 'Composition') {
    fail('This file has no composition "Name" { } block, so there is nothing to show.');
    return done();
  }

  for (const [key, value] of Object.entries(ast)) {
    if (TOP_LEVEL_KEYS.has(key) || isEmpty(value)) continue;
    fail(
      `This starter doesn't show "${key}" yet, so it would do nothing on screen. ` +
        'Remove it, or teach the renderer (main.js) to draw it.'
    );
  }

  // ─── 2. Objects ────────────────────────────────────────────
  const objects = Array.isArray(ast.objects) ? ast.objects : [];
  if (objects.length === 0) warn('The composition has no objects, so the page will be empty.');

  const byName = new Map();
  for (const obj of objects) {
    if (byName.has(obj.name)) {
      fail(`Two objects are named "${obj.name}". Give each object its own name.`, obj);
    }
    byName.set(obj.name, obj);
  }

  const sceneObjects = [];
  for (const obj of objects) {
    const label = `"${obj.name}"`;

    for (const [key, value] of Object.entries(obj)) {
      if (OBJECT_KEYS.has(key) || isEmpty(value)) continue;
      fail(`${label} uses "${key}", which this starter doesn't run.`, obj);
    }
    for (const d of obj.directives || []) {
      if (d && d.type !== 'trait') {
        fail(`${label} has a "${d.type}" block, which this starter doesn't run.`, d.loc ? d : obj);
      }
    }

    // Properties
    const props = {};
    for (const p of obj.properties || []) {
      if (/^on[_A-Z]/.test(p.key) || p.key === 'lifecycle') {
        const event = p.key;
        misplacedHandlers.add(obj.name);
        const example = showedLogicExample
          ? ' (see the example above).'
          : ', like this:\n' +
            `    logic {\n      ${event}(event) {\n        if (event.target == "${obj.name}") { ... }\n      }\n    }`;
        showedLogicExample = true;
        fail(
          `${label}: code inside "${event} { }" is skipped by the HoloScript parser when it sits ` +
            `inside an object, so it would never run. Move it into the logic block${example}`,
          p.loc ? p : obj
        );
        continue;
      }
      if (p.key in props) fail(`${label} sets "${p.key}" twice.`, p.loc ? p : obj);
      props[p.key] = p.value;
    }

    const hasType = 'type' in props;
    const hasGeometry = 'geometry' in props;
    let allowed = null;
    let kind = 'object';
    if (hasType && hasGeometry) {
      fail(`${label} has both "type" and "geometry". Pick one.`, obj);
    } else if (hasType) {
      kind = String(props.type);
      allowed = LIGHT_AND_TEXT_TYPES[props.type] || null;
      if (!allowed) {
        fail(
          `${label}: type "${props.type}" isn't something this starter draws ` +
            `(${Object.keys(LIGHT_AND_TEXT_TYPES).join(', ')}).` +
            suggest(props.type, Object.keys(LIGHT_AND_TEXT_TYPES), '"', '"'),
          obj
        );
      }
    } else if (hasGeometry) {
      kind = 'shape';
      allowed = GEOMETRY_PROPERTIES;
    } else {
      fail(
        `${label} has no geometry or type, so nothing would appear. ` +
          'Add geometry: "cube" (or sphere, plane, cylinder, torus, cone).',
        obj
      );
    }

    if (allowed) {
      for (const [key, value] of Object.entries(props)) {
        if (!allowed.includes(key)) {
          fail(
            `${label}: "${key}" does nothing on a ${kind} in this starter.` +
              suggest(key, allowed, '"', '"'),
            obj
          );
          continue;
        }
        const why = checkValue(PROPERTY_RULES[key], value);
        if (why) fail(`${label}: ${key}: ${show(value)} ${why}`, obj);
      }
    }

    // Traits
    const traits = {};
    for (const t of obj.traits || []) {
      const name = t.name;
      if (name in traits) fail(`${label} has @${name} twice.`, obj);
      traits[name] = t.config || {};
      const spec = STARTER_TRAITS[name];
      if (!spec) {
        refusedTraits.add(`${obj.name}|${name}`);
        if (isKnownTrait(core, name)) {
          fail(
            `${label}: @${name} is a real HoloScript trait, but this starter's renderer doesn't ` +
              'run it, so it would do nothing on screen. Remove it, or add it to the renderer ' +
              '(main.js and starter/vocabulary.js).',
            obj
          );
        } else {
          fail(
            `${label}: @${name} is not a HoloScript trait.` +
              suggest(name, Object.keys(STARTER_TRAITS), '@', ''),
            obj
          );
        }
        continue;
      }
      if (!hasGeometry) {
        fail(`${label}: @${name} only works on shapes in this starter, not on a ${kind}.`, obj);
        continue;
      }
      for (const [param, value] of Object.entries(t.config || {})) {
        const rule = spec.params[param];
        if (!rule) {
          const names = Object.keys(spec.params);
          fail(
            `${label}: @${name} has no "${param}" setting in this starter.` +
              (names.length
                ? suggest(param, names, '"', '"') + ` Its settings are: ${names.join(', ')}.`
                : ` @${name} takes no settings.`),
            obj,
            `${obj.name}|${name}|${param}`
          );
          continue;
        }
        const why = checkValue(rule, value);
        if (why) {
          fail(
            `${label}: @${name}(${param}: ${show(value)}) ${why}`,
            obj,
            `${obj.name}|${name}|${param}`
          );
        }
      }
    }
    // A misspelled trait already got a "did you mean" above; don't also report
    // what is missing because of it.
    const misspelt = new Set(
      Object.keys(traits)
        .filter((n) => !STARTER_TRAITS[n])
        .map((n) =>
          suggest(n, Object.keys(STARTER_TRAITS), '', '').replace(/^ Did you mean |\?$/g, '')
        )
    );
    for (const name of Object.keys(traits)) {
      for (const needed of (STARTER_TRAITS[name] && STARTER_TRAITS[name].requires) || []) {
        if (needed in traits) continue;
        if (misspelt.has(needed)) {
          handledKeys.add(`${obj.name}|${name}|requires`); // core would report it too
          continue;
        }
        const reason =
          needed === 'collidable' ? ' Without it, it would fall through the floor forever.' : '';
        fail(
          `${label}: @${name} needs @${needed} on the same object.${reason}`,
          obj,
          `${obj.name}|${name}|requires`
        );
      }
    }
    if ('physics' in traits && props.geometry === 'plane') {
      fail(
        `${label}: a plane has no thickness, so it can't have @physics in this starter. ` +
          'Use a thin cube (scale: [2, 0.05, 2]) for a falling board.',
        obj
      );
    }
    if ('collidable' in traits && isVec3(props.rotation)) {
      if (props.rotation.some((deg) => !Number.isInteger(deg / 90))) {
        fail(
          `${label}: solid (@collidable) objects can only be turned in steps of 90° in this ` +
            `starter, because its physics uses boxes that don't tilt. rotation: ${show(props.rotation)} ` +
            'would make the collisions wrong.',
          obj
        );
      }
    }

    const line = lineOf(obj);
    sceneObjects.push({ name: obj.name, props, traits, ...(line ? { line } : {}) });
  }

  // ─── 3. HoloScript core's own value checks ─────────────────
  if (typeof core.ConfabulationValidator === 'function') {
    try {
      const report = new core.ConfabulationValidator({}).validateComposition(ast);
      for (const e of report.errors || []) {
        if (CORE_CODES_HANDLED_HERE.has(e.code)) continue;
        if (refusedTraits.has(`${e.objectName}|${e.traitName}`)) continue;
        const key =
          e.code === 'CONFAB_MISSING_REQUIRED_TRAIT'
            ? `${e.objectName}|${e.traitName}|requires`
            : `${e.objectName}|${e.traitName}|${e.propertyName}`;
        if (handledKeys.has(key)) continue;
        fail(`"${e.objectName}": ${e.message} (HoloScript core check)`, byName.get(e.objectName));
      }
      for (const w of report.warnings || []) {
        if (CORE_CODES_HANDLED_HERE.has(w.code)) continue;
        if (refusedTraits.has(`${w.objectName}|${w.traitName}`)) continue;
        warn(`${w.message} (HoloScript core check)`, byName.get(w.objectName));
      }
    } catch (err) {
      fail(`HoloScript core's value checks crashed on this scene: ${messageOf(err)}`);
    }
  } else {
    fail(
      "HoloScript core's value checks were not found. This starter needs @holoscript/core 8.9 " +
        'or newer (it uses ConfabulationValidator).'
    );
  }

  // ─── 4. Logic block ────────────────────────────────────────
  const handlers = {};
  const named = { on_click: new Set(), on_grab: new Set() };
  const unconditional = { on_click: false, on_grab: false };
  const logic = ast.logic;
  if (logic) {
    for (const action of logic.actions || []) {
      fail(`logic: "action ${action.name}" isn't run by this starter yet.`, action);
    }
    for (const h of logic.handlers || []) {
      const spec = STARTER_EVENTS[h.event];
      if (!spec) {
        fail(
          `logic: this starter never sends "${h.event}", so that handler would never run. ` +
            `It sends: ${Object.keys(STARTER_EVENTS).join(', ')}.` +
            suggest(h.event, Object.keys(STARTER_EVENTS), '', ''),
          h
        );
        continue;
      }
      if (handlers[h.event]) {
        fail(
          `logic: "${h.event}" is written twice. Put everything in one handler and use ` +
            'if (event.target == "Name") to tell objects apart.',
          h
        );
        continue;
      }
      const params = h.parameters || [];
      if (params.length > 1) fail(`logic: ${h.event} takes one input, (event).`, h);
      const ctx = {
        event: h.event,
        spec,
        param: params[0] ? params[0].name : null,
        byName,
        fail,
        named: named[h.event],
        conditional: false,
        unconditionalRef: unconditional,
      };
      checkStatements(h.body || [], ctx, h);
      handlers[h.event] = { param: ctx.param, body: stripLoc(h.body || []) };
    }
  }

  // Interactive traits with nothing to do.
  for (const o of sceneObjects) {
    if (misplacedHandlers.has(o.name)) continue;
    if ('clickable' in o.traits && !unconditional.on_click && !named.on_click.has(o.name)) {
      warn(
        `"${o.name}" is @clickable, but no on_click handler mentions it, so clicking it does nothing.`,
        byName.get(o.name)
      );
    }
  }

  return done({
    name: ast.name || 'Untitled',
    objects: sceneObjects,
    handlers,
  });

  function done(scene = null) {
    const ok = errors.length === 0;
    return { ok, errors, warnings, scene: ok ? scene : null };
  }
}

// ─── Logic statements ────────────────────────────────────────
function checkStatements(list, ctx, owner) {
  for (const stmt of list) checkStatement(stmt, ctx, owner);
}

function checkStatement(stmt, ctx, owner) {
  const where = stmt && stmt.loc ? stmt : owner;
  const { fail } = ctx;
  if (!stmt) return;

  if (stmt.type === 'IfStatement') {
    const target = targetTest(stmt.condition, ctx);
    if (target === null) {
      fail(
        `logic (${ctx.event}): this starter can only test which object it was, written as ` +
          `if (${ctx.param || 'event'}.target == "ObjectName").` +
          (ctx.param ? '' : ` Add (event) after ${ctx.event} to use it.`),
        where
      );
      return;
    }
    const obj = ctx.byName.get(target);
    if (!obj) {
      fail(
        `logic (${ctx.event}): there is no object named "${target}".` +
          suggest(target, [...ctx.byName.keys()], '"', '"'),
        where
      );
    } else if (!(obj.traits || []).some((t) => t.name === ctx.spec.needsTrait)) {
      fail(
        `logic (${ctx.event}): "${target}" isn't @${ctx.spec.needsTrait}, so this never happens. ` +
          `Add @${ctx.spec.needsTrait} to "${target}".`,
        where
      );
    }
    ctx.named.add(target);
    const inner = { ...ctx, conditional: true };
    checkStatements(stmt.consequent || [], inner, owner);
    const alt = stmt.alternate;
    if (Array.isArray(alt)) checkStatements(alt, inner, owner);
    else if (alt) checkStatement(alt, inner, owner);
    return;
  }

  const call = stmt.type === 'ExpressionStatement' ? stmt.expression : null;
  if (call && call.type === 'CallExpression' && call.callee && call.callee.type === 'Identifier') {
    const fn = call.callee.name;
    if (!(fn in STARTER_FUNCTIONS)) {
      fail(
        `logic (${ctx.event}): this starter can't run "${fn}(...)" yet. ` +
          `It can run: ${Object.keys(STARTER_FUNCTIONS).join(', ')}.` +
          suggest(fn, Object.keys(STARTER_FUNCTIONS), '', ''),
        where
      );
      return;
    }
    if (!ctx.conditional) ctx.unconditionalRef[ctx.event] = true;
    const args = call.arguments || [];
    const usage = `Write it as ${STARTER_FUNCTIONS[fn].usage}.`;
    if (args.length !== 2) {
      fail(`logic (${ctx.event}): ${fn} takes two inputs. ${usage}`, where);
      return;
    }
    if (fn === 'toggle_trait') {
      const [target, trait] = args;
      const isEventTarget = isEventTargetRef(target, ctx);
      if (!isEventTarget) {
        const name = stringLiteral(target);
        if (name === null) {
          fail(
            `logic (${ctx.event}): toggle_trait needs an object name in quotes, or event.target. ${usage}`,
            where
          );
        } else if (!ctx.byName.has(name)) {
          fail(
            `logic (${ctx.event}): there is no object named "${name}".` +
              suggest(name, [...ctx.byName.keys()], '"', '"'),
            where
          );
        }
      }
      const traitName = stringLiteral(trait);
      if (traitName === null || !TOGGLEABLE_TRAITS.includes(traitName)) {
        fail(
          `logic (${ctx.event}): toggle_trait can switch ${TOGGLEABLE_TRAITS.join(' or ')} in this ` +
            `starter${traitName ? `, not "${traitName}"` : ''}.`,
          where
        );
      }
      return;
    }
    if (fn === 'spawn') {
      const [what, at] = args;
      const name = stringLiteral(what);
      const obj = name === null ? null : ctx.byName.get(name);
      if (name === null) {
        fail(`logic (${ctx.event}): spawn needs an object name in quotes. ${usage}`, where);
      } else if (!obj) {
        fail(
          `logic (${ctx.event}): there is no object named "${name}" to copy.` +
            suggest(name, [...ctx.byName.keys()], '"', '"'),
          where
        );
      } else if (!(obj.properties || []).some((p) => p.key === 'geometry')) {
        fail(
          `logic (${ctx.event}): spawn can only copy shapes, and "${name}" has no geometry.`,
          where
        );
      }
      const pos = numberArray(at);
      if (!pos || pos.length !== 3) {
        fail(`logic (${ctx.event}): spawn needs a position like [0, 5, -3]. ${usage}`, where);
      }
      return;
    }
  }

  fail(`logic (${ctx.event}): this starter can't run that kind of line yet (${stmt.type}).`, where);
}

/** `event.target == "Name"` → "Name"; anything else → null. */
function targetTest(cond, ctx) {
  if (!cond || cond.type !== 'BinaryExpression') return null;
  if (cond.operator !== '==' && cond.operator !== '===') return null;
  if (isEventTargetRef(cond.left, ctx)) return stringLiteral(cond.right);
  if (isEventTargetRef(cond.right, ctx)) return stringLiteral(cond.left);
  return null;
}

function isEventTargetRef(node, ctx) {
  return Boolean(
    ctx.param &&
    node &&
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.object &&
    node.object.type === 'Identifier' &&
    node.object.name === ctx.param &&
    node.property === 'target'
  );
}

function stringLiteral(node) {
  return node && node.type === 'Literal' && typeof node.value === 'string' ? node.value : null;
}

/** [1, -2, 3.5] written as literals → [1, -2, 3.5]; anything else → null. */
export function numberArray(node) {
  if (!node || node.type !== 'ArrayExpression') return null;
  const out = [];
  for (const el of node.elements || []) {
    const n = numberLiteral(el);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

function numberLiteral(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'number') return node.value;
  if (node.type === 'UnaryExpression' && node.operator === '-') {
    const inner = numberLiteral(node.argument);
    return inner === null ? null : -inner;
  }
  return null;
}

// ─── Values ──────────────────────────────────────────────────
function checkValue(rule, value) {
  if (!rule) return null;
  const unit = rule.unit ? ` ${rule.unit}` : '';
  switch (rule.type) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number.';
      if (rule.above !== undefined && !(value > rule.above)) {
        return `must be more than ${rule.above}${unit}.`;
      }
      if (rule.min !== undefined && value < rule.min) return `must be at least ${rule.min}${unit}.`;
      if (rule.max !== undefined && value > rule.max) return `must be at most ${rule.max}${unit}.`;
      return null;
    case 'boolean':
      return typeof value === 'boolean' ? null : 'must be true or false.';
    case 'string':
      return typeof value === 'string' ? null : 'must be text in quotes.';
    case 'color':
      return typeof value === 'string' && COLOR.test(value)
        ? null
        : 'must be a color like "#ff4444".';
    case 'enum':
      return rule.values.includes(value)
        ? null
        : `must be one of: ${rule.values.join(', ')}.` +
            suggest(String(value), rule.values, '"', '"');
    case 'vec3':
      return isVec3(value)
        ? null
        : `must be three numbers like [0, 1, -3]${unit ? ` (${rule.unit})` : ''}.`;
    case 'scale':
      if (typeof value === 'number') return value > 0 ? null : 'must be more than 0.';
      if (isVec3(value)) return value.every((n) => n > 0) ? null : 'must all be more than 0.';
      return 'must be a number or three numbers like [1, 1, 1].';
    default:
      return null;
  }
}

function isVec3(v) {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

// ─── Helpers ─────────────────────────────────────────────────
function isKnownTrait(core, name) {
  try {
    return typeof core.isKnownTrait === 'function' ? Boolean(core.isKnownTrait(name)) : false;
  } catch {
    return false;
  }
}

function isEmpty(value) {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

function problem(message, node) {
  const line = lineOf(node);
  return line ? { line, message } : { message };
}

function lineOf(node) {
  if (!node || typeof node !== 'object') return undefined;
  if (typeof node.line === 'number') return node.line;
  const loc = node.loc;
  if (loc && loc.start && typeof loc.start.line === 'number') return loc.start.line;
  if (loc && typeof loc.line === 'number') return loc.line;
  return undefined;
}

function messageOf(e) {
  if (!e) return 'unknown problem';
  if (typeof e === 'string') return e;
  return e.message || String(e);
}

function show(value) {
  return JSON.stringify(value);
}

function stripLoc(value) {
  return JSON.parse(JSON.stringify(value, (k, v) => (k === 'loc' || k === 'span' ? undefined : v)));
}

/** " Did you mean @grabbable?" when a close name exists, else "". */
export function suggest(word, candidates, before, after) {
  const w = String(word).toLowerCase();
  let best = null;
  let bestDistance = Infinity;
  for (const c of candidates) {
    const d = distance(w, String(c).toLowerCase());
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  const limit = w.length >= 5 ? 2 : 1;
  return best !== null && bestDistance > 0 && bestDistance <= limit
    ? ` Did you mean ${before}${best}${after}?`
    : '';
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** One problem per line, "Line 12: ..." when the line is known. */
export function formatProblems(problems) {
  return problems.map((p) => (p.line ? `Line ${p.line}: ${p.message}` : p.message));
}
