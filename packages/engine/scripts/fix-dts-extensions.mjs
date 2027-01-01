#!/usr/bin/env node
// Rewrites relative specifiers in emitted .d.ts files so they carry explicit
// file extensions (.js) or /index.js for directories. Required for consumers
// using moduleResolution node16/nodenext, where extensionless relative imports
// in ESM declaration files fail to resolve (issue #686).
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const distDir = path.resolve(process.argv[2] ?? 'dist');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

const JS_EXT = /\.(js|mjs|cjs|json|node)$/;

function resolveSpecifier(fromFile, spec) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null;
  if (JS_EXT.test(spec)) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const tsExt = spec.match(/\.(ts|tsx|mts|cts)$/);
  if (tsExt) {
    const stripped = spec.slice(0, -tsExt[0].length);
    const target = path.resolve(path.dirname(fromFile), stripped);
    if (fs.existsSync(target + '.d.ts')) {
      const jsExt = tsExt[0] === '.mts' ? '.mjs' : tsExt[0] === '.cts' ? '.cjs' : '.js';
      return stripped + jsExt;
    }
    return null;
  }
  if (fs.existsSync(base + '.d.ts')) return spec + '.js';
  if (fs.existsSync(path.join(base, 'index.d.ts'))) return spec.replace(/\/$/, '') + '/index.js';
  return null;
}

let changedFiles = 0;
let changedSpecs = 0;
const unresolved = new Set();

for (const file of walk(distDir)) {
  const text = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const edits = [];
  const visit = (node) => {
    let lit = null;
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      lit = node.moduleSpecifier;
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      lit = node.argument.literal;
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      lit = node.arguments[0];
    } else if (
      ts.isModuleDeclaration(node) &&
      ts.isStringLiteral(node.name) &&
      node.name.text.startsWith('.')
    ) {
      lit = node.name;
    }
    if (lit) {
      const spec = lit.text;
      const next = resolveSpecifier(file, spec);
      if (next) {
        edits.push({ start: lit.getStart(sf) + 1, end: lit.getEnd() - 1, text: next });
      } else if ((spec.startsWith('./') || spec.startsWith('../')) && !JS_EXT.test(spec)) {
        unresolved.add(path.relative(distDir, file) + ': ' + spec);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) continue;
  let out = text;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  fs.writeFileSync(file, out);
  changedFiles++;
  changedSpecs += edits.length;
}

console.log(
  '[engine dts] rewrote ' +
    changedSpecs +
    ' relative specifiers in ' +
    changedFiles +
    ' declaration files'
);
if (unresolved.size) {
  console.log('[engine dts] unresolved relative specifiers:');
  for (const u of unresolved) console.log('  ' + u);
}
