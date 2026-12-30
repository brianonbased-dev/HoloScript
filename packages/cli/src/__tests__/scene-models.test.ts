import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findModel, loadModels } from '../scene-models';

const TREE = path.resolve(__dirname, '../../../studio/public/models/tree.glb');
let root: string;
const put = (name: string, data: string | Buffer = 'x') => {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-models-'));
  put('package.json', '{}');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('where a 3D model is looked for', () => {
  it.each([
    ['scenes/a.glb', 'a.glb'],
    ['scenes/models/a.glb', 'a.glb'],
    ['scenes/assets/models/a.glb', 'a.glb'],
    ['scenes/models/a.glb', '/models/a.glb'],
    ['public/models/a.glb', '/models/a.glb'],
  ])('%s for %s', (where, name) => {
    const file = put(where);
    expect(findModel(name, path.join(root, 'scenes/world.holo'))).toBe(file);
  });

  it('first in the folder that is given, and nowhere outside the project', () => {
    put('scenes/a.glb');
    const given = put('art/models/a.glb');
    const scene = path.join(root, 'scenes/world.holo');
    expect(findModel('a.glb', scene, path.join(root, 'art'))).toBe(given);
    put('inner/package.json', '{}');
    put('public/b.glb');
    expect(findModel('b.glb', path.join(root, 'inner/world.holo'))).toBeUndefined();
  });

  it('puts what a .gltf keeps beside it into it', () => {
    put(
      'm/a.gltf',
      '{"buffers":[{"uri":"a%20b.bin"}],"images":[{"uri":"p.png"},{"uri":"no.png"}]}'
    );
    put('m/a b.bin', 'data');
    put('m/p.png', 'pic');
    const { 'm/a.gltf': bytes } = loadModels(['m/a.gltf', 'no.glb'], path.join(root, 'w.holo'));
    const { buffers, images } = JSON.parse(Buffer.from(bytes).toString());
    expect(buffers[0].uri).toBe('data:application/octet-stream;base64,ZGF0YQ==');
    expect(images).toEqual([{ uri: 'data:image/png;base64,cGlj' }, { uri: 'no.png' }]);
  });
});

describe('holoscript compile', () => {
  const compile = (...more: string[]) =>
    spawnSync(
      process.execPath,
      [path.resolve(__dirname, '../../dist/cli.js'), 'compile', path.join(root, 'w.holo'), ...more],
      { encoding: 'utf-8' }
    );
  const json = (file: string) => {
    const data = fs.readFileSync(path.join(root, file));
    return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString());
  };

  it('writes a .glb with the models in it, and says which it did not find', () => {
    put(
      'w.holo',
      'composition "W" { object "T" { model: "tree.glb" } object "N" { model: "no.glb" } }'
    );
    put('models/tree.glb', fs.readFileSync(TREE));
    const { status, stderr } = compile('--target', 'glb', '-o', path.join(root, 'out.glb'));
    expect(status).toBe(0);
    expect(json('out.glb').meshes).toHaveLength(4);
    expect(stderr).toContain('"no.glb" is not in the exported file: it was not found.');
    expect(stderr).not.toContain('tree.glb');
  });

  it('writes a .gltf that names its data, and a .usdz, with the folder that is given', () => {
    put('w.holo', 'composition "W" { object "T" { model: "tree.glb" } }');
    put('art/tree.glb', fs.readFileSync(TREE));
    const art = ['--assets', path.join(root, 'art')];
    expect(compile('--target', 'gltf', ...art, '-o', path.join(root, 'my w.gltf')).status).toBe(0);
    const gltf = JSON.parse(fs.readFileSync(path.join(root, 'my w.gltf'), 'utf-8'));
    expect(gltf.buffers[0].uri).toBe('my%20w.bin');
    expect(fs.statSync(path.join(root, 'my w.bin')).size).toBe(gltf.buffers[0].byteLength);
    const usdz = compile('--target', 'usdz', ...art, '-o', path.join(root, 'w.usdz'));
    expect(usdz.status).toBe(0);
    expect(usdz.stderr).not.toContain('is not in the exported file');
    expect(fs.readFileSync(path.join(root, 'w.usdz'), 'latin1')).toContain('</Models/M0_tree_glb>');
  });
});
