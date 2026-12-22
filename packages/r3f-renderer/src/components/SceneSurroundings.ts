/**
 * What is around a scene rather than in it: sky, fog, where you look from, and something for
 * metal and glass to reflect. Reads the nodes the compiler makes and sets them on the page's own
 * three.js scene, putting back what was there when the scene goes away. Fetches nothing.
 */
import { createContext, createElement, useLayoutEffect, useMemo, type ReactElement, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { Color, Fog, type PerspectiveCamera, type Texture } from 'three';
import type { R3FNode } from '@holoscript/core';
import { skyNamed, skyTexture } from '../utils/skies';
import { anyShadow, findNode } from '../utils/sceneForWindow';

/** What shiny things reflect, or null where nothing gives one (MeshNode on its own). */
export const SurroundingsContext = createContext<Texture | null>(null);

function needsReflections(node: R3FNode): boolean {
  const own = { ...node.props, ...(node.props?.materialProps as Record<string, unknown> | undefined) };
  return Number(own.metalness) >= 0.5 || Number(own.transmission) > 0 || (node.children ?? []).some(needsReflections);
}

function point(value: unknown): [number, number, number] | null {
  return Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))
    ? (value as [number, number, number])
    : null;
}

export function SceneSurroundings({ node, children }: { node: R3FNode; children?: ReactNode }): ReactElement {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);

  const skyName = findNode(node, 'Environment')?.props.preset;
  const sky = skyNamed(skyName);
  const plain = typeof skyName === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(skyName) ? skyName : null;
  const reflects = needsReflections(node);
  const texture = useMemo(() => (sky ? skyTexture(sky) : null), [sky]);
  useLayoutEffect(() => () => texture?.dispose(), [texture]);
  // Gold under a night sky would reflect the dark and look black, so it gets a lit room instead.
  const room = reflects && (!sky || sky === 'night');
  const roomTexture = useMemo(() => (room ? skyTexture('studio') : null), [room]);
  useLayoutEffect(() => () => roomTexture?.dispose(), [roomTexture]);

  // An `environment` block's own fog comes after a preset sky's, so the last one wins.
  const fogs = (node.children ?? []).filter((child) => child.type === 'fog');
  const fog = fogs[fogs.length - 1]?.props;
  const fogText = fog ? JSON.stringify([fog.color, fog.near, fog.far]) : '';
  useLayoutEffect(() => {
    if (!fogText && !sky && !plain) return undefined;
    const before = { background: scene.background, fog: scene.fog };
    if (fogText) {
      const [color, near, far] = JSON.parse(fogText) as [string, number, number];
      scene.fog = new Fog(color, near, far);
      if (!sky && !plain) scene.background = new Color(color);
    }
    if (plain) scene.background = new Color(plain);
    if (sky) scene.background = texture;
    return () => {
      scene.background = before.background;
      scene.fog = before.fog;
    };
  }, [scene, sky, plain, texture, fogText]);

  const view = findNode(node, 'Camera')?.props;
  const viewText = view ? JSON.stringify([view.position, view.lookAt, view.fov]) : '';
  useLayoutEffect(() => {
    if (!viewText) return undefined;
    const [from, to, fov] = JSON.parse(viewText) as unknown[];
    const lens = (camera as PerspectiveCamera).isPerspectiveCamera ? (camera as PerspectiveCamera) : null;
    const before = { position: camera.position.clone(), turn: camera.quaternion.clone(), fov: lens?.fov };
    const place = point(from);
    if (place) camera.position.set(...place);
    camera.lookAt(...(point(to) ?? [0, 0, 0]));
    if (lens && typeof fov === 'number' && fov > 0 && fov < 180) lens.fov = fov;
    lens?.updateProjectionMatrix();
    return () => {
      camera.position.copy(before.position);
      camera.quaternion.copy(before.turn);
      if (lens && before.fov !== undefined) lens.fov = before.fov;
      lens?.updateProjectionMatrix();
    };
  }, [camera, viewText]);

  const shadows = anyShadow(node);
  useLayoutEffect(() => {
    if (!shadows || gl.shadowMap.enabled) return undefined;
    gl.shadowMap.enabled = true;
    return () => {
      gl.shadowMap.enabled = false;
    };
  }, [gl, shadows]);

  return createElement(SurroundingsContext.Provider, { value: roomTexture ?? texture }, children);
}
