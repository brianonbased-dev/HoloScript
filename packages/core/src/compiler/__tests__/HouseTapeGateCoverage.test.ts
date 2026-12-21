/**
 * #715 r5 (Chief Linguist ruling 2): every public method matching /^(compile|generate)/ on every
 * CompilerBase subclass in the repo is either GATED for @house_tape (CompilerBase's
 * HOUSE_TAPE_GATED_ENTRIES, or an entry that runs only through a gated one on the same instance)
 * or on an explicit, commented EXEMPT list below. A new public compile/generate method on any
 * subclass fails this test until someone gates it or exempts it in writing.
 *
 * Source scan (TypeScript parser, no import needed, so it covers subclasses that cannot load in a
 * sparse checkout) + a runtime pass over every subclass that does load.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { HOUSE_TAPE_GATED_ENTRIES } from '../CompilerBase';
import { parseHolo } from '../../parser/HoloCompositionParser';

const ts = createRequire(import.meta.url)('typescript') as typeof import('typescript');

// ── Explicit lists (every entry says why) ────────────────────────────────────────────────────────
// Key: `Class.method` for instance members, `Class.static method` for static ones.

/**
 * EXEMPT: public compile and generate methods that no @house_tape composition can reach, so no gate
 * is needed. Adding to this list needs a reason that is true of the method's input.
 */
export const HOUSE_TAPE_EXEMPT: Record<string, string> = {
  'NIRToWGSLCompiler.compileNIRGraph':
    'Input is a NIR graph JSON string (neuromorphic nodes and edges), never a HoloScript composition; it carries no traits and the output is numeric WGSL.',
  'NIRToWGSLCompiler.compileGraph':
    'Input is a NIRGraph object (neuromorphic nodes and edges), never a HoloScript composition; it carries no traits and the output is numeric WGSL.',
  'NIRToWGSLCompiler.generateShaderForNode':
    'Input is one NIR node (a neuron type and numeric parameters), never a HoloScript composition; the output is one numeric WGSL shader.',
};

/**
 * GATED BY DELEGATION: not in HOUSE_TAPE_GATED_ENTRIES, but the body calls this.compile(...) on the
 * same instance first. `this` is the CompilerBase Proxy, so the gate fires there. Proven at runtime
 * below with a real tape composition.
 */
export const HOUSE_TAPE_DELEGATING: Record<string, string> = {
  'GaussianSplattingCompiler.compileExtended':
    'Runs this.compile(composition, ...) before anything else; compile is gated.',
  'ColyseusCompiler.compileSource':
    'Parses the .holo source text, then runs this.compile(composition, ...); compile is gated. Its first argument is text, so the gate itself cannot see it.',
};

/** Classes whose handlesHouseTape() returns true: they run assertHouseTapeComposition themselves. */
export const SELF_VALIDATING = new Set(['Native2DCompiler', 'NextJSCompiler']);

// ── Source scan ─────────────────────────────────────────────────────────────────────────────────
const CORE_SRC = resolve(import.meta.dirname, '../..');
const PACKAGES = resolve(CORE_SRC, '../..');
const NAME = /^(compile|generate)/;

function walkTs(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f === 'dist' || f === '__tests__' || f.startsWith('.')) continue;
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) walkTs(p, out);
    else if (/\.ts$/.test(f) && !/\.(d|test|spec)\.ts$/.test(f)) out.push(p);
  }
  return out;
}

interface ClassInfo {
  name: string;
  file: string;
  base: string;
  methods: Array<{ name: string; isStatic: boolean; isAsync: boolean }>;
}

function scanClasses(): Map<string, ClassInfo> {
  const classes = new Map<string, ClassInfo>();
  const files: string[] = [];
  for (const pkg of readdirSync(PACKAGES)) walkTs(join(PACKAGES, pkg, 'src'), files);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (!/\bextends\s+[A-Za-z_$][\w$]*/.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    const visit = (node: import('typescript').Node) => {
      if (ts.isClassDeclaration(node) && node.name) {
        const ext = node.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword);
        const baseExpr = ext?.types[0]?.expression;
        const base = baseExpr && ts.isIdentifier(baseExpr) ? baseExpr.text : '';
        const methods: ClassInfo['methods'] = [];
        for (const m of node.members) {
          const mods = ts.canHaveModifiers(m) ? (ts.getModifiers(m) ?? []) : [];
          const has = (k: import('typescript').SyntaxKind) => mods.some((x) => x.kind === k);
          if (has(ts.SyntaxKind.PrivateKeyword) || has(ts.SyntaxKind.ProtectedKeyword)) continue;
          const nm = m.name;
          if (!nm || ts.isPrivateIdentifier(nm)) continue;
          const name = ts.isIdentifier(nm) || ts.isStringLiteral(nm) ? nm.text : '';
          if (!name || !NAME.test(name)) continue;
          const isStatic = has(ts.SyntaxKind.StaticKeyword);
          if (ts.isMethodDeclaration(m)) {
            methods.push({ name, isStatic, isAsync: has(ts.SyntaxKind.AsyncKeyword) });
          } else if (
            ts.isPropertyDeclaration(m) &&
            m.initializer &&
            (ts.isArrowFunction(m.initializer) || ts.isFunctionExpression(m.initializer))
          ) {
            methods.push({ name, isStatic, isAsync: false });
          } else if (ts.isGetAccessor(m)) {
            methods.push({ name, isStatic, isAsync: false });
          }
        }
        classes.set(node.name.text + '@' + relative(PACKAGES, file), {
          name: node.name.text,
          file: relative(PACKAGES, file).split(sep).join('/'),
          base,
          methods,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return classes;
}

/** Subclasses of CompilerBase (direct or through another subclass), by resolved class name. */
function subclasses(all: Map<string, ClassInfo>): ClassInfo[] {
  const byName = new Map<string, ClassInfo[]>();
  for (const c of all.values()) byName.set(c.name, [...(byName.get(c.name) ?? []), c]);
  const memo = new Map<ClassInfo, boolean>();
  const reaches = (c: ClassInfo, depth = 0): boolean => {
    if (memo.has(c)) return memo.get(c)!;
    memo.set(c, false);
    let r = false;
    if (c.base === 'CompilerBase') r = true;
    else if (c.base && depth < 12)
      r = (byName.get(c.base) ?? []).some((b) => reaches(b, depth + 1));
    memo.set(c, r);
    return r;
  };
  return [...all.values()].filter((c) => c.name !== 'CompilerBase' && reaches(c));
}

const scanned = scanClasses();
const subs = subclasses(scanned);
const base = [...scanned.values()].find(
  (c) => c.name === 'CompilerBase' && c.file.endsWith('compiler/CompilerBase.ts')
)!;

/** Names that count as gated: the proxy's entry set, plus entries that call a gated one on `this`. */
const GATED = HOUSE_TAPE_GATED_ENTRIES;

type Row = { cls: string; file: string; method: string; isStatic: boolean };
const rows: Row[] = [];
for (const c of [base, ...subs]) {
  for (const m of c.methods) {
    rows.push({ cls: c.name, file: c.file, method: m.name, isStatic: m.isStatic });
  }
}
const keyOf = (r: Row) => `${r.cls}.${r.isStatic ? 'static ' : ''}${r.method}`;

describe('R18 gate coverage: every public compile and generate method on every CompilerBase subclass', () => {
  it('finds CompilerBase and the subclasses (scan sanity)', () => {
    expect(base).toBeTruthy();
    expect(subs.length).toBeGreaterThan(40);
    console.log(
      `GATE-SCAN subclasses=${subs.length} files=${new Set(subs.map((s) => s.file)).size} methods=${rows.length}`
    );
  });

  it('classifies every method: gated, self-validating, or explicitly exempt', () => {
    const gated: string[] = [];
    const selfValidating: string[] = [];
    const exempt: string[] = [];
    const delegating: string[] = [];
    const unclassified: string[] = [];
    for (const r of rows) {
      const k = keyOf(r);
      if (!r.isStatic && SELF_VALIDATING.has(r.cls)) selfValidating.push(k);
      else if (k in HOUSE_TAPE_EXEMPT) exempt.push(k);
      else if (!r.isStatic && GATED.has(r.method)) gated.push(k);
      else if (!r.isStatic && k in HOUSE_TAPE_DELEGATING) delegating.push(k);
      else unclassified.push(k);
    }
    console.log('GATE-LIST gated(' + gated.length + '): ' + gated.join(', '));
    console.log(
      'GATE-LIST selfValidating(' + selfValidating.length + '): ' + selfValidating.join(', ')
    );
    console.log('GATE-LIST gatedByDelegation(' + delegating.length + '): ' + delegating.join(', '));
    console.log('GATE-LIST exempt(' + exempt.length + '): ' + exempt.join(', '));
    console.log('GATE-LIST unclassified(' + unclassified.length + '): ' + unclassified.join(', '));
    expect(unclassified, 'neither gated nor on the commented exempt list').toEqual([]);
  });

  it('every exempt or delegating entry still names a real method (no stale entries)', () => {
    const real = new Set(rows.map(keyOf));
    expect(
      [...Object.keys(HOUSE_TAPE_EXEMPT), ...Object.keys(HOUSE_TAPE_DELEGATING)].filter(
        (k) => !real.has(k)
      )
    ).toEqual([]);
  });

  it('every exempt or delegating entry carries a reason', () => {
    for (const [k, why] of [
      ...Object.entries(HOUSE_TAPE_EXEMPT),
      ...Object.entries(HOUSE_TAPE_DELEGATING),
    ]) {
      expect(why.trim().length, k).toBeGreaterThan(15);
    }
  });
});

// ── Runtime pass: load every subclass, then prove the gate on a real tape composition ───────────
const TAPE_SRC = `composition "Desk" {
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984" }
  }
  object "price" { @tape_price { tape: "btc_tape" field: "reader_value" } }
}`;
const tapeComposition = () => {
  const r = parseHolo(TAPE_SRC);
  if (!r.success || !r.ast) throw new Error('parse failed');
  return r.ast;
};
async function outcome(fn: () => unknown): Promise<string> {
  try {
    const r = fn();
    if (r && typeof (r as Promise<unknown>).then === 'function') await r;
    return 'returned';
  } catch (e) {
    return String((e as Error)?.message ?? e);
  }
}

describe('R18 gate coverage, runtime: every loadable subclass refuses a tape on every gated entry', () => {
  const loaded: string[] = [];
  const notLoaded: Array<[string, string]> = [];
  const notConstructed: Array<[string, string]> = [];
  const proven: string[] = [];
  const results: Array<() => Promise<void>> = [];

  it('loads each subclass file and records which could not load', async () => {
    const { CompilerBase } = await import('../CompilerBase');
    const files = [...new Set(subs.map((s) => s.file))].sort();
    for (const f of files) {
      const abs = resolve(PACKAGES, f);
      let mod: Record<string, unknown>;
      try {
        mod = (await import(/* @vite-ignore */ abs)) as Record<string, unknown>;
      } catch (e) {
        notLoaded.push([
          f,
          String((e as Error).message)
            .split('\n')[0]
            .slice(0, 120),
        ]);
        continue;
      }
      loaded.push(f);
      for (const c of subs.filter((s) => s.file === f)) {
        const Cls = mod[c.name] as (new (...a: unknown[]) => object) | undefined;
        if (typeof Cls !== 'function' || !(Cls.prototype instanceof (CompilerBase as never)))
          continue;
        let inst: Record<string, unknown> | undefined;
        for (const args of [[], [{}]]) {
          try {
            inst = new Cls(...args) as Record<string, unknown>;
            break;
          } catch (e) {
            if (args.length)
              notConstructed.push([c.name, String((e as Error).message).slice(0, 100)]);
          }
        }
        if (!inst) continue;
        const self = (inst as { handlesHouseTape?: () => boolean }).handlesHouseTape?.() === true;
        expect(self, c.name + ' handlesHouseTape() matches SELF_VALIDATING').toBe(
          SELF_VALIDATING.has(c.name)
        );
        if (self) continue;
        const names = new Set<string>([
          ...c.methods.filter((m) => !m.isStatic).map((m) => m.name),
          ...[...GATED].filter((n) => typeof inst![n] === 'function'),
        ]);
        for (const n of names) {
          const k = `${c.name}.${n}`;
          if (k in HOUSE_TAPE_EXEMPT) continue;
          if (!GATED.has(n) && !(k in HOUSE_TAPE_DELEGATING)) continue;
          results.push(async () => {
            const comp = tapeComposition();
            const fnn = (inst as Record<string, (...a: unknown[]) => unknown>)[n].bind(inst);
            const arg =
              n === 'compileAll'
                ? [[{ name: 'Desk', composition: comp }], 'token']
                : n === 'compileSource'
                  ? [TAPE_SRC, 'desk.holo', 'token']
                  : [comp, 'token'];
            const msg = await outcome(() => fnn(...arg));
            expect(msg, `${k} must refuse a tape composition`).toMatch(/\[HT_TARGET\]/);
            proven.push(k);
          });
        }
      }
    }
    console.log(`GATE-LOAD loaded(${loaded.length}/${files.length}): ${loaded.join(', ')}`);
    console.log(
      `GATE-LOAD notLoaded(${notLoaded.length}): ${notLoaded.map(([f, e]) => f + ' [' + e + ']').join('; ')}`
    );
    console.log(
      `GATE-LOAD notConstructed(${notConstructed.length}): ${notConstructed.map(([c, e]) => c + ' [' + e + ']').join('; ')}`
    );
    expect(loaded.length).toBeGreaterThan(0);
  });

  it('each gated or delegating method on each constructible subclass throws HT_TARGET for a tape composition', async () => {
    for (const run of results) await run();
    console.log(`GATE-PROVEN ${proven.length} methods: ${proven.join(', ')}`);
    expect(proven.length).toBeGreaterThan(0);
  });
});
