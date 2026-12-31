/**
 * What the wizard's last screen lists.
 *
 * Every entry is a target of HoloScript's own ExportManager that turns the wizard's starter
 * code into a file with the visitor's object in it. The test beside this file compiles the
 * code to each one, so a target that stops working cannot stay listed. No total is printed:
 * docs/NUMBERS.md asks for that, and the old "38 targets, 11 native engines" counted nine
 * names that are not targets and listed engines as if they were outputs.
 */
export const COMPILE_TARGET_GROUPS: ReadonlyArray<{
  label: string;
  targets: ReadonlyArray<{ id: string; name: string }>;
}> = [
  {
    label: 'Game engines and worlds',
    targets: [
      { id: 'unity', name: 'Unity' },
      { id: 'unreal', name: 'Unreal' },
      { id: 'godot', name: 'Godot' },
      { id: 'vrchat', name: 'VRChat' },
    ],
  },
  {
    label: 'Phones and headsets',
    targets: [
      { id: 'ios', name: 'iOS' },
      { id: 'android', name: 'Android' },
      { id: 'android-xr', name: 'Android XR' },
      { id: 'visionos', name: 'visionOS' },
      { id: 'openxr', name: 'OpenXR' },
    ],
  },
  {
    label: 'Web',
    targets: [
      { id: 'webgpu', name: 'WebGPU' },
      { id: 'wasm', name: 'WebAssembly' },
      { id: 'svg', name: 'SVG' },
    ],
  },
  {
    label: 'Robotics, film and data',
    targets: [
      { id: 'urdf', name: 'URDF' },
      { id: 'sdf', name: 'Gazebo SDF' },
      { id: 'mjcf', name: 'MuJoCo' },
      { id: 'usd', name: 'USD' },
      { id: 'dtdl', name: 'Azure Digital Twins' },
    ],
  },
];
