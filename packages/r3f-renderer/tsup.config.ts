import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'hooks/useWebcamGaze': 'src/hooks/useWebcamGaze.ts',
    // Browser-safe Scene IR entry: the package root also reaches engine and other Node-only code.
    scene: 'src/scene.ts',
  },
  format: ['esm'],
  dts: false, // DTS via tsc separately — tsup DTS worker can't resolve R3F JSX augmentations
  clean: true,
  sourcemap: true,
  treeshake: true,
  // Things in a scene fall (utils/falling.ts). The engine's physics is taken in here from its source, where
  // each part is its own file, so only the rigid bodies come along. From its built file, or left to the
  // page's own bundler, every visitor downloads its cloth, fluids and soft bodies too.
  // So are the parts that run a scene's actions and rules (utils/behavior.ts), without the parsers.
  noExternal: [/^@holoscript\/engine\/(?:physics|runtime\/profiles\/actions)$/, '@holoscript/uaal', /^@holoscript\/std\/uaal-abi$/],
  loader: { '.wgsl': 'text' },
  esbuildOptions(options) {
    options.alias = { ...options.alias, '@holoscript/engine/physics': '../engine/src/physics/index.ts', '@holoscript/engine/runtime/profiles/actions': '../engine/src/runtime/profiles/DeterministicHsplusActionRuntime.ts', '@holoscript/uaal': '../uaal/src/index.ts', '@holoscript/std/uaal-abi': '../std/src/uaal-abi.ts' };
  },
  external: [
    'react',
    'react-dom',
    'three',
    '@react-three/fiber',
    '@react-three/drei',
    '@react-three/postprocessing',
    '@react-three/rapier',
  ],
});
