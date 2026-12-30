import * as fs from 'fs';
import * as path from 'path';

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/**
 * Where a 3D model that a scene names is: in the folder the user gave, beside the scene, in a
 * `models` or `assets/models` folder there, or in the `public` folder of the project around it.
 */
export function findModel(name: string, scene: string, assets?: string): string | undefined {
  const inside = name.replace(/^\/+/, '');
  const beside = path.dirname(path.resolve(scene));
  const places = [
    ...(assets ? [assets, path.join(assets, 'models')] : []),
    beside,
    path.join(beside, 'models'),
    path.join(beside, 'assets'),
    path.join(beside, 'assets', 'models'),
  ];
  for (let folder = beside; ; folder = path.dirname(folder)) {
    places.push(path.join(folder, 'public'));
    const ends = ['package.json', '.git'].some((one) => fs.existsSync(path.join(folder, one)));
    if (ends || folder === path.dirname(folder)) break;
  }
  return places.map((place) => path.resolve(place, inside)).find(isFile);
}

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** A .gltf keeps its data and pictures in files beside it. They are put into it. */
function wholeGltf(file: string): Uint8Array {
  const gltf = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, { uri?: string }[]>;
  for (const one of [...(gltf.buffers ?? []), ...(gltf.images ?? [])]) {
    if (!one.uri || one.uri.startsWith('data:')) continue;
    const beside = path.resolve(path.dirname(file), decodeURIComponent(one.uri));
    if (!isFile(beside)) continue; // the exporter says so
    const type = TYPES[path.extname(beside).toLowerCase()] ?? 'application/octet-stream';
    one.uri = `data:${type};base64,${fs.readFileSync(beside).toString('base64')}`;
  }
  return Buffer.from(JSON.stringify(gltf));
}

/** The bytes of each model that can be found, by the name the scene gives it. */
export function loadModels(
  names: string[],
  scene: string,
  assets?: string
): Record<string, Uint8Array> {
  const models: Record<string, Uint8Array> = {};
  for (const name of names) {
    const file = findModel(name, scene, assets);
    if (!file) continue;
    try {
      models[name] = /\.gltf$/i.test(file) ? wholeGltf(file) : fs.readFileSync(file);
    } catch {
      models[name] = fs.readFileSync(file); // not JSON: the exporter says so
    }
  }
  return models;
}
