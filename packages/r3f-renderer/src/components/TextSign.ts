/**
 * Writing in a scene, drawn with the visitor's own fonts onto a clear sheet. drei's Text fetches
 * a font from another site; this fetches nothing.
 */
import { createElement, useContext, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import type { R3FNode } from '@holoscript/core';
import { checkSceneAnimations } from '@holoscript/core/compiler/scene-render-helpers';
import { CanvasTexture, DoubleSide, FrontSide, SRGBColorSpace, type Object3D } from 'three';
import { useSceneAnimations } from '../hooks/useSceneAnimations';
import { restPlace } from '../utils/playing';
import { ReactionsContext } from './SceneReactions';

/** Longer writing is cut, with a mark to show it. */
export const MAX_SIGN_CHARS = 300;
const PIXELS = 96; // height of a line on the sheet
const LINE = 1.25; // height of a line, in letters
const FONT = `600 ${PIXELS}px system-ui, -apple-system, "Segoe UI", sans-serif`;

export function signLines(text: unknown): string[] {
  const words = typeof text === 'string' || typeof text === 'number' ? String(text) : '';
  const kept = words.length > MAX_SIGN_CHARS ? `${words.slice(0, MAX_SIGN_CHARS - 1)}…` : words;
  return kept.trim() ? kept.split(/\\n|\n/) : [];
}

export function drawSign(lines: string[], color: string): { texture: CanvasTexture; aspect: number } | null {
  const sheet = typeof document === 'undefined' ? null : document.createElement('canvas');
  const pen = sheet?.getContext('2d');
  if (!sheet || !pen || !lines.length) return null;
  pen.font = FONT;
  const wide = Math.max(...lines.map((line) => pen.measureText(line).width)) + PIXELS * 0.4;
  const high = lines.length * PIXELS * LINE;
  // A long line is drawn smaller, not cut: graphics cards take sheets up to about this wide.
  const fit = Math.min(1, 4096 / wide);
  sheet.width = Math.ceil(wide * fit);
  sheet.height = Math.ceil(high * fit);
  pen.scale(fit, fit);
  pen.font = FONT;
  pen.fillStyle = color;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  lines.forEach((line, i) => pen.fillText(line, wide / 2, (i + 0.5) * PIXELS * LINE));
  const texture = new CanvasTexture(sheet);
  texture.colorSpace = SRGBColorSpace;
  return { texture, aspect: wide / high };
}

export function TextSign({ node }: { node: R3FNode }): ReactElement | null {
  const { props, animations } = node;
  const reacts = !!node.whenThen;
  const ref = useRef<Object3D | null>(null);
  const pointer = useContext(ReactionsContext);
  const lines = signLines(props.text);
  const said = lines.join('\n');
  const color = typeof props.color === 'string' ? props.color : '#18181b';
  // A colour that changes is laid over white letters, so that they are drawn once.
  const changes = !!node.plays || checkSceneAnimations(animations).some(({ tracks }) => tracks.some(({ property }) => property === 'color'));
  const ink = changes ? '#ffffff' : color;
  const over = changes ? color : '#ffffff';
  const sign = useMemo(() => drawSign(said ? said.split('\n') : [], ink), [said, ink]);
  useSceneAnimations(node, ref, undefined, { color: over, opacity: 1, transparent: true });
  useLayoutEffect(() => () => sign?.texture.dispose(), [sign]);
  if (!sign) return null;
  const letter = Number(props.fontSize ?? props.size) > 0 ? Number(props.fontSize ?? props.size) : 0.5;
  const high = lines.length * letter * LINE;
  // Writing with nothing to do lets the pointer through, so a label on a button does not block it.
  const key = props.sceneKey as string;
  const on = (tell: (key: string, pointerType: string) => void) => (e: { stopPropagation(): void; pointerType: string }) => {
    e.stopPropagation();
    tell(key, e.pointerType);
  };
  const listens = reacts && pointer
    ? { onClick: on(pointer.click), onPointerDown: on(pointer.down), onPointerOver: on(pointer.over), onPointerOut: () => pointer.out(key) }
    : {};
  return createElement(
    'mesh',
    { ...listens, ref, userData: { ...(reacts && { sceneKey: key }), ...(animations && { rest: restPlace(props) }) }, position: props.position as never, rotation: props.rotation as never, scale: props.scale as never },
    createElement('planeGeometry', { args: [high * sign.aspect, high] }),
    createElement('meshBasicMaterial', {
      map: sign.texture,
      color: over,
      transparent: true,
      toneMapped: false,
      side: props.oneSided ? FrontSide : DoubleSide,
      depthWrite: false,
    })
  );
}
