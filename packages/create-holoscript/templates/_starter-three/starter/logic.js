/**
 * Runs the logic block's handlers.
 * ────────────────────────────────
 * The handlers arrive as HoloScript's own parse tree (from
 * @holoscript/core's parser, passed through starter/check.js, which has already
 * refused anything this file cannot run). Supported:
 *
 *   on_click(event) { ... }   on_grab(event) { ... }
 *   if (event.target == "Name") { ... } else { ... }
 *   toggle_trait("Name" or event.target, "glowing" | "hoverable")
 *   spawn("Name", [x, y, z])
 *
 * `api` supplies toggle_trait and spawn; `event.target` is the instance that
 * was clicked or grabbed. Copies made by spawn answer to their original's name.
 */
export function runHandler(handler, event, api) {
  if (!handler) return;
  const scope = { param: handler.param, event };
  runStatements(handler.body, scope, api);
}

function runStatements(list, scope, api) {
  for (const stmt of list || []) runStatement(stmt, scope, api);
}

function runStatement(stmt, scope, api) {
  if (stmt.type === 'IfStatement') {
    if (evaluateCondition(stmt.condition, scope)) {
      runStatements(stmt.consequent, scope, api);
    } else if (Array.isArray(stmt.alternate)) {
      runStatements(stmt.alternate, scope, api);
    } else if (stmt.alternate) {
      runStatement(stmt.alternate, scope, api);
    }
    return;
  }
  if (stmt.type === 'ExpressionStatement' && stmt.expression.type === 'CallExpression') {
    const name = stmt.expression.callee.name;
    const args = stmt.expression.arguments.map((a) => evaluate(a, scope));
    if (typeof api[name] !== 'function') {
      throw new Error(
        `The starter has no function "${name}" (the checker should have refused it).`
      );
    }
    api[name](...args);
    return;
  }
  throw new Error(`The starter cannot run a ${stmt.type} (the checker should have refused it).`);
}

function evaluateCondition(cond, scope) {
  const left = evaluate(cond.left, scope);
  const right = evaluate(cond.right, scope);
  return nameOf(left) === nameOf(right);
}

/** An instance compares by the name it answers to; a string is a name. */
function nameOf(value) {
  return value && typeof value === 'object' && 'name' in value ? value.name : value;
}

function evaluate(node, scope) {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'UnaryExpression':
      return -evaluate(node.argument, scope);
    case 'ArrayExpression':
      return node.elements.map((el) => evaluate(el, scope));
    case 'MemberExpression':
      if (node.object.type === 'Identifier' && node.object.name === scope.param) {
        return scope.event[node.property];
      }
      break;
    default:
      break;
  }
  throw new Error(
    `The starter cannot work out a ${node.type} (the checker should have refused it).`
  );
}
