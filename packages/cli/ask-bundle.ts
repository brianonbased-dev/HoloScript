/**
 * What `holoscript ask` runs, built into one file (dist/ask.mjs) with React and three.js in it, so
 * that installing the command line brings no 3D packages along, and no other command loads them.
 * Studio's own reader and Studio's own window: what Studio cannot do is then named in the same words.
 */
export { readScene } from '../studio-fresh/lib/sceneFromCode';
export { sceneAt } from '../r3f-renderer/src/sceneAt';
