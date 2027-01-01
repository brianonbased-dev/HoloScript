/**
 * What a node-service build would leave out of a composition.
 *
 * NodeServiceCompiler turns services, endpoints and their handlers into a program. Everything else
 * in the file used to disappear without a word: a button, an action or a timer was dropped and the
 * built program still answered "ok". This module finds each such part, so that a build which is
 * going to be installed can stop and name it.
 *
 * It lists what the compiler does carry and refuses the rest. A new kind of block in the language
 * is therefore refused here until the compiler supports it.
 *
 * Plain properties (`role: "..."`) ask for nothing to happen. They are not refused, and come back
 * as `notCarried` for the build to report.
 *
 * @module @holoscript/core/compiler/NodeServiceRefusals
 */

import type {
  HoloComposition,
  HoloDomainBlock,
  HoloObjectDecl,
} from '../parser/HoloCompositionTypes';
import { KNOWN_CONNECTORS } from '../traits/constants';

/** One part of the source that the build can't carry out. */
export interface UnsupportedConstruct {
  /** What it is: `trait`, `action`, `handler`, `block`, `endpoint`, `setting` and so on. */
  readonly kind: string;
  /** As the source writes it, for example `@button` or `schedule "Nightly"`. */
  readonly name: string;
  /** Where it sits, for example `object "StatusCard"`. */
  readonly where: string;
  /** Why the build can't carry it out. */
  readonly reason: string;
  readonly line?: number;
}

export interface NodeServiceCoverage {
  readonly unsupported: readonly UnsupportedConstruct[];
  /** Plain properties that stay in the source and have no effect on the program. */
  readonly notCarried: readonly string[];
  /** The file has no endpoint, so the program does nothing but answer `/health`. */
  readonly onlyHealth: boolean;
}

export class UnsupportedConstructError extends Error {
  readonly unsupported: readonly UnsupportedConstruct[];

  constructor(target: string, unsupported: readonly UnsupportedConstruct[]) {
    const count = unsupported.length;
    super(
      [
        `The ${target} build can't carry out ${count} ${count === 1 ? 'part' : 'parts'} of this file, so nothing was built:`,
        ...unsupported.map(
          (part) =>
            `  - ${part.name} in ${part.where}${part.line ? ` (line ${part.line})` : ''}: ${part.reason}`
        ),
      ].join('\n')
    );
    this.name = 'UnsupportedConstructError';
    this.unsupported = unsupported;
  }
}

/** The route the compiler makes from an object or block, or null when it makes none. */
export interface RouteFacts {
  readonly method: string;
  readonly path: string;
  readonly handlerName: string;
  readonly hasBody: boolean;
}

export interface NodeServiceFacts {
  /** The port the program will listen on. */
  readonly port: number;
  /** The file and the name in the program that a service of this name gets. */
  namesOf(service: string): { readonly file: string; readonly variable: string };
  isServiceBlock(block: HoloDomainBlock): boolean;
  isServiceObject(object: HoloObjectDecl): boolean;
  routeOfObject(object: HoloObjectDecl): RouteFacts | null;
  routeOfBlock(block: HoloDomainBlock): RouteFacts | null;
}

type Fields = Record<string, unknown>;

const NO_EFFECT = 'nothing in the built program would do this';

const COMPOSITION_FIELDS = new Set(['type', 'name', 'metadata', 'objects', 'domainBlocks']);
const OBJECT_FIELDS = new Set([
  'type',
  'id',
  'name',
  'declarationKind',
  '__holo_id',
  'position',
  'scale',
  'rotation',
  'properties',
  'state',
  'traits',
  'directives',
  'keptHandlers',
]);
const BLOCK_FIELDS = new Set([
  'type',
  'domain',
  'keyword',
  'name',
  'domainTags',
  'traits',
  'properties',
  'children',
  'eventHandlers',
]);
/** Where the parser notes the place in the source. */
const PLACE_FIELDS = new Set(['loc', 'range', 'start', 'end', 'line', 'column']);

/** The compiler writes a pass-through function for these and never connects it to the route. */
const PLACEHOLDER_TRAITS = new Set(['middleware', 'auth', 'rate_limit', 'cors', 'validation']);

/** The settings the compiler reads from each trait's own braces. */
const TRAIT_SETTINGS: Readonly<Record<string, readonly string[]>> = {
  service: [],
  endpoint: [],
  http: ['method', 'path'],
  route: ['method', 'path'],
  handler: ['name', 'handler', '_arg0', 'body', 'code', 'implementation'],
  connector: [],
  env: [],
  deploy: [],
};
const ROUTE_TRAITS = new Set(['http', 'route', 'handler']);
const SETUP_TRAITS = new Set(['connector', 'env', 'deploy']);

const ROUTE_PROPERTIES = ['method', 'path', 'handler', 'handlerBody', 'handler_body', 'body'];
const SETUP_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  connector: ['connector_name'],
  env: ['env_name', 'env_required', 'env_default'],
  deploy: ['platform', 'healthPath'],
};
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/** The steps and values the compiler can write out in a handler. */
const HANDLER_NODES = new Set([
  'Assignment',
  'VariableDeclaration',
  'ReturnStatement',
  'ExpressionStatement',
  'MethodCall',
  'Literal',
  'Identifier',
  'BinaryExpression',
  'UnaryExpression',
  'MemberExpression',
  'CallExpression',
  'ArrayExpression',
  'ObjectExpression',
]);

const bare = (name: string): string => name.replace(/^@/, '');
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

function lineOf(node: unknown): number | undefined {
  const fields = (node ?? {}) as { loc?: { start?: { line?: number } } };
  return fields.loc?.start?.line;
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === false || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value as object).length === 0;
}

/** `stateMachines` reads "state machines". */
const words = (field: string): string => field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

export function checkNodeServiceCoverage(
  composition: HoloComposition,
  facts: NodeServiceFacts
): NodeServiceCoverage {
  const unsupported: UnsupportedConstruct[] = [];
  const notCarried: string[] = [];
  const whole = `composition "${composition.name}"`;

  /** The line of the object or block being checked, for parts the parser gives no place. */
  let ownerLine: number | undefined;

  const refuse = (
    kind: string,
    name: string,
    where: string,
    reason: string,
    node?: unknown
  ): void => {
    const line = lineOf(node) ?? ownerLine;
    unsupported.push({ kind, name, where, reason, ...(line ? { line } : {}) });
  };

  /** Refuses each field of a node that is not among those the compiler reads. */
  const refuseOtherFields = (node: unknown, known: ReadonlySet<string>, where: string): void => {
    for (const [field, value] of Object.entries(node as Fields)) {
      if (known.has(field) || PLACE_FIELDS.has(field) || isEmpty(value)) continue;
      const items = Array.isArray(value) ? value : [value];
      for (const item of items) {
        const label = text((item as Fields | null)?.['name']);
        refuse(
          field,
          label ? `${words(field)} "${label}"` : words(field),
          where,
          NO_EFFECT,
          item ?? node
        );
      }
    }
  };

  const checkSteps = (body: unknown, name: string, where: string): void => {
    if (Array.isArray(body)) {
      body.forEach((step) => checkSteps(step, name, where));
      return;
    }
    if (!body || typeof body !== 'object') return;
    const type = (body as Fields)['type'];
    if (typeof type === 'string' && /^[A-Z]/.test(type) && !HANDLER_NODES.has(type)) {
      refuse('step', type, `${name} in ${where}`, "the build can't write out this step", body);
      return;
    }
    for (const [field, value] of Object.entries(body as Fields)) {
      if (!PLACE_FIELDS.has(field)) checkSteps(value, name, where);
    }
  };

  const checkProperties = (
    entries: ReadonlyArray<readonly [string, unknown]>,
    read: ReadonlySet<string>,
    where: string
  ): void => {
    for (const [key, value] of entries) {
      if ((value as Fields | null)?.['type'] === 'EventHandler') continue; // with the handlers
      if (key === 'port') {
        if (Number(value) !== facts.port) {
          refuse(
            'setting',
            `port: ${String(value)}`,
            where,
            `the program listens on ${facts.port}`
          );
        }
      } else if (!read.has(key)) {
        notCarried.push(`${where}: ${key}`);
      }
    }
  };

  const checkSetup = (trait: string, get: (key: string) => unknown, where: string): void => {
    if (trait === 'env' && !text(get('env_name'))) {
      refuse('trait', '@env', where, 'it needs an env_name');
    }
    if (trait === 'connector') {
      const name = text(get('connector_name'));
      if (!name || !(KNOWN_CONNECTORS as readonly string[]).includes(name)) {
        refuse(
          'trait',
          '@connector',
          where,
          name ? `"${name}" is not a known connector` : 'it needs a connector_name'
        );
      }
    }
    if (trait === 'deploy') {
      const platform = text(get('platform')) ?? 'railway';
      if (platform !== 'railway') {
        refuse('trait', '@deploy', where, `it can't set up "${platform}", only railway`);
      }
    }
  };

  /** Who has each file, name and endpoint of the program. The first one would get all of it. */
  const taken = new Map<string, string>();
  let routes = 0;

  const checkService = (name: string, where: string, node: unknown, hasRoute: boolean): void => {
    const { file, variable } = facts.namesOf(name);
    if (!/^[a-z]/i.test(variable)) {
      refuse('service', where, whole, 'its name has to start with a letter', node);
    }
    // Some disks take "Status" and "status" for the same file.
    const keys = [`file ${file.toLowerCase()}`, `name ${variable}`];
    const other = keys.map((key) => taken.get(key)).find(Boolean);
    if (other) {
      refuse(
        'service',
        where,
        whole,
        `${other} gets the same file in the program, so one of them would be lost. Give it another name`,
        node
      );
    }
    for (const key of keys) if (!taken.has(key)) taken.set(key, where);
    // The compiler gives a service without an endpoint this one.
    if (!hasRoute && !taken.has('GET /health')) taken.set('GET /health', `${where} (by itself)`);
  };

  const checkRoute = (route: RouteFacts, where: string, node: unknown): void => {
    routes++;
    const { method, path } = route;
    if (!METHODS.has(method)) {
      refuse('setting', `method: "${method}"`, where, 'it is not an HTTP method', node);
    }
    if (!path.startsWith('/')) {
      refuse('setting', `path: "${path}"`, where, `it never answers. Write "/${path}"`, node);
    }
    // A path answers in any case, with or without a slash at its end, and a part like `:id` takes all.
    const place = path
      .toLowerCase()
      .replace(/:\w+/g, ':')
      .replace(/(?!^)\/$/, '');
    const other =
      taken.get(`${method} ${place}`) ??
      (method === 'HEAD' ? taken.get(`GET ${place}`) : undefined);
    if (other) {
      refuse(
        'endpoint',
        `${method} ${path}`,
        where,
        `${other} answers there first, so this would never run`,
        node
      );
    } else taken.set(`${method} ${place}`, where);
    if (!route.hasBody) {
      refuse('endpoint', `endpoint "${route.handlerName}"`, where, 'it has no steps to run', node);
    }
  };

  /** `inBlock`: written inside a service block, where only routes are read. */
  const checkObject = (object: HoloObjectDecl, parent: string, inBlock: boolean): void => {
    ownerLine = lineOf(object);
    const where = `object "${object.name}"${parent}`;
    const properties = new Map<string, unknown>(
      (object.properties ?? []).map((property) => [property.key, property.value])
    );
    const get = (key: string): unknown => properties.get(key);
    const isService = inBlock || facts.isServiceObject(object);
    const route = isService ? facts.routeOfObject(object) : null;
    const read = new Set<string>(route ? ROUTE_PROPERTIES : []);
    if (isService && !inBlock) checkService(object.name, where, object, Boolean(route));

    /** The traits the compiler reads once. `@http` and `@route` are one to it. */
    const seen = new Map<string, string>();
    for (const trait of object.traits ?? []) {
      const name = bare(trait.name);
      const settings = Object.keys(trait.config ?? {});
      if (PLACEHOLDER_TRAITS.has(name)) {
        refuse(
          'trait',
          `@${name}`,
          where,
          'the build only makes an empty placeholder, so it would protect nothing',
          trait
        );
        continue;
      }
      if (!isService || !(name in TRAIT_SETTINGS) || (inBlock && SETUP_TRAITS.has(name))) {
        refuse('trait', `@${name}`, where, NO_EFFECT, trait);
        continue;
      }
      if ((ROUTE_TRAITS.has(name) || name === 'endpoint') && !route) {
        refuse('trait', `@${name}`, where, 'it needs @http, or a method and a path', trait);
        continue;
      }
      const once = name === 'route' ? 'http' : name;
      const before = seen.get(once);
      if (before && (ROUTE_TRAITS.has(name) || SETUP_TRAITS.has(name))) {
        refuse('trait', `@${name}`, where, `only the @${before} before it is read`, trait);
        continue;
      }
      seen.set(once, name);
      if (SETUP_TRAITS.has(name)) {
        SETUP_PROPERTIES[name].forEach((key) => read.add(key));
        checkSetup(name, get, where);
      }
      for (const setting of settings) {
        const own = get(setting);
        if (once === 'http' && own !== undefined && own !== (trait.config as Fields)[setting]) {
          refuse(
            'setting',
            `@${name} { ${setting} }`,
            where,
            `the object has another ${setting}, and that one is read`,
            trait
          );
        }
        if (!TRAIT_SETTINGS[name].includes(setting)) {
          refuse(
            'setting',
            `@${name} { ${setting} }`,
            where,
            "the build doesn't read this setting",
            trait
          );
        }
      }
    }

    if (route) checkRoute(route, where, object);
    else if (inBlock && !(object.traits ?? []).length) {
      refuse(
        'object',
        `object "${object.name}"`,
        `service${parent.replace(/^ of/, '')}`,
        NO_EFFECT,
        object
      );
    }
    if (!route && !isEmpty(object.state?.properties)) {
      refuse('state', 'state', where, 'the program would not keep it', object.state);
    }

    const handlerSettings = (object.traits ?? []).find((trait) => bare(trait.name) === 'handler')
      ?.config as Fields | undefined;
    const bodies = [
      ...['handlerBody', 'handler_body', 'body'].filter((key) => !isEmpty(get(key))),
      ...['body', 'code', 'implementation']
        .filter((key) => !isEmpty(handlerSettings?.[key]))
        .map((key) => `@handler { ${key} }`),
    ];
    const hasOwnBody = bodies.length > 0;
    for (const extra of bodies.slice(1)) {
      refuse('setting', extra, where, `the endpoint already has the steps of ${bodies[0]}`, object);
    }
    for (const directive of (object.directives ?? []) as Fields[]) {
      const type = String(directive['type'] ?? '');
      const name = String(directive['name'] ?? '');
      if (type === 'trait') continue; // the same entry as in `traits`
      if (type === 'method' && route && name === route.handlerName) {
        if (hasOwnBody) {
          refuse(
            'action',
            `action "${name}"`,
            where,
            'the endpoint already has other steps',
            directive
          );
          continue;
        }
        checkSteps(directive['body'], `action ${name}`, where);
        continue;
      }
      const kind = type === 'method' ? 'action' : type || 'part';
      refuse(kind, name ? `${kind} "${name}"` : kind, where, NO_EFFECT, directive);
    }

    const handlers = (object.keptHandlers ?? []).map((handler) => handler.event);
    for (const property of object.properties ?? []) {
      const isHandler = (property.value as unknown as Fields | null)?.['type'] === 'EventHandler';
      if (isHandler && !handlers.includes(property.key)) handlers.push(property.key);
    }
    for (const event of handlers) refuse('handler', `${event}()`, where, NO_EFFECT, object);

    for (const key of ['position', 'scale', 'rotation'] as const) {
      if (!isEmpty(object[key])) notCarried.push(`${where}: ${key}`);
    }
    checkProperties([...properties], read, where);
    refuseOtherFields(object, OBJECT_FIELDS, where);
  };

  const checkBlock = (block: HoloDomainBlock): void => {
    ownerLine = lineOf(block);
    const where = `${block.keyword} "${block.name}"`;
    if (!facts.isServiceBlock(block)) {
      refuse('block', where, `composition "${composition.name}"`, NO_EFFECT, block);
      return;
    }
    const properties = block.properties ?? {};
    const get = (key: string): unknown => properties[key];
    const route = facts.routeOfBlock(block);
    const hasChildRoute = (block.children ?? []).some((child) => facts.routeOfObject(child));
    const read = new Set<string>(route ? ROUTE_PROPERTIES : []);

    for (const written of block.traits ?? []) {
      const name = bare(written);
      if (PLACEHOLDER_TRAITS.has(name)) {
        refuse(
          'trait',
          `@${name}`,
          where,
          'the build only makes an empty placeholder, so it would protect nothing',
          block
        );
      } else if (SETUP_TRAITS.has(name)) {
        SETUP_PROPERTIES[name].forEach((key) => read.add(key));
        checkSetup(name, get, where);
      } else if (name !== 'service' && !(route && (name === 'http' || name === 'route'))) {
        refuse('trait', `@${name}`, where, 'put it on an object inside the service', block);
      }
    }

    checkService(block.name, where, block, Boolean(route) || hasChildRoute);
    if (route) checkRoute(route, where, block);
    for (const child of block.children ?? []) checkObject(child, ` of "${block.name}"`, true);
    for (const handler of block.eventHandlers ?? []) {
      if (route && handler.event === route.handlerName) {
        checkSteps(handler.body, `${handler.event}()`, where);
      } else {
        refuse('handler', `${handler.event}()`, where, NO_EFFECT, handler);
      }
    }
    checkProperties(Object.entries(properties), read, where);
    refuseOtherFields(block, BLOCK_FIELDS, where);
  };

  refuseOtherFields(composition, COMPOSITION_FIELDS, whole);
  for (const block of composition.domainBlocks ?? []) checkBlock(block);
  for (const object of composition.objects ?? []) checkObject(object, '', false);

  return { unsupported, notCarried, onlyHealth: routes === 0 };
}
