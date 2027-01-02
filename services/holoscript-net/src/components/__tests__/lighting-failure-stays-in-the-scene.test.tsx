import React, { Suspense, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { R3FNode } from '@holoscript/core';

// One failed lighting picture used to blank holoscript.net. drei's <Environment preset> fetches
// an .hdr file from another host; when that request failed, the error left the 3D canvas and
// React removed the whole page (measured in a browser: no text, no elements under #root).
// Every lighting picture now goes through SceneLighting, which catches a failed load and lets a
// slow one wait by itself. A browser proves the page; these tests hold the pieces in place.

const { envCalls, Null, Environment } = vi.hoisted(() => {
  const calls: Array<Record<string, unknown>> = [];
  return {
    envCalls: calls,
    Null: () => null,
    Environment: (props: Record<string, unknown>) => {
      calls.push({ ...props });
      return null;
    },
  };
});

vi.mock('@react-three/drei', () => ({ Environment, Sparkles: Null, Text: Null }));
vi.mock('@holoscript/r3f-renderer', () => ({
  MeshNode: Null,
  ShaderMeshNode: Null,
  hasShaderTrait: () => false,
  AnimatedMeshNode: Null,
  LODMeshNode: Null,
  hasLOD: () => false,
  DraftMeshNode: Null,
  partitionStudioChildren: (children: R3FNode[] | undefined) => ({
    batchableDraftMeshes: [],
    rest: children ?? [],
  }),
  buildScatterMesh: () => null,
  resolveEnvironmentPreset: (props: { preset?: string }) => props.preset ?? 'studio',
}));
vi.mock('../PostProcessingNode', () => ({ PostProcessingNode: Null }));
vi.mock('../GLTFModelNode', () => ({ GLTFModelNode: Null }));
vi.mock('../scene/CompiledLotusMeshNode', () => ({ CompiledLotusMeshNode: Null }));
vi.mock('../scene/TimelineDriver', () => ({ TimelineDriver: Null }));
vi.mock('../scene/AnimatedTransformGroup', () => ({ AnimatedTransformGroup: Null }));

import { LightingBoundary, R3FNodeRenderer, SceneLighting } from '../R3FNodeRenderer';

const SRC = fileURLToPath(new URL('../../', import.meta.url));

/** Every hand-written component file of the service, tests left out. */
function componentFiles(dir: string = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : componentFiles(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

afterEach(() => {
  envCalls.length = 0;
  vi.restoreAllMocks();
});

describe('a lighting picture that fails stays inside its scene', () => {
  it('LightingBoundary is an error boundary: React hands it the failure and it draws nothing', () => {
    // getDerivedStateFromError is what makes React stop a thrown error at this component.
    expect(typeof LightingBoundary.getDerivedStateFromError).toBe('function');
    expect(LightingBoundary.getDerivedStateFromError()).toEqual({ failed: true });

    const child = <group />;
    const boundary = new LightingBoundary({ children: child });
    expect(boundary.state).toEqual({ failed: false });
    expect(boundary.render()).toBe(child);

    boundary.state = LightingBoundary.getDerivedStateFromError();
    expect(boundary.render()).toBeNull();
  });

  it('says once in the console which picture failed, and does not throw again', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const boundary = new LightingBoundary({ children: null });
    expect(() =>
      boundary.componentDidCatch(new Error('Could not load potsdamer_platz_1k.hdr: Failed to fetch')),
    ).not.toThrow();
    expect(() => boundary.componentDidCatch('not even an Error')).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[1])).toContain('potsdamer_platz_1k.hdr');
  });

  it('SceneLighting fences drei’s Environment twice: boundary outside, its own Suspense inside', () => {
    const tree = SceneLighting({ preset: 'city', background: false }) as ReactElement<{ children: ReactElement }>;
    expect(tree.type).toBe(LightingBoundary);

    const waitingRoom = tree.props.children as ReactElement<{ fallback: unknown; children: ReactElement }>;
    expect(isValidElement(waitingRoom)).toBe(true);
    expect(waitingRoom.type).toBe(Suspense);
    expect(waitingRoom.props.fallback).toBeNull();

    const picture = waitingRoom.props.children as ReactElement<Record<string, unknown>>;
    expect(picture.type).toBe(Environment);
    expect(picture.props).toEqual({ preset: 'city', background: false });
  });

  it('SceneLighting still mounts the picture it was asked for when nothing fails', () => {
    renderToStaticMarkup(<SceneLighting preset="dawn" />);
    expect(envCalls).toEqual([{ preset: 'dawn' }]);
  });

  it('a scene’s own Environment node goes through SceneLighting', () => {
    const node = { type: 'Environment', props: { preset: 'sunset', background: true } } as unknown as R3FNode;
    const drawn = R3FNodeRenderer({ node }) as ReactElement<Record<string, unknown>>;
    expect(drawn.type).toBe(SceneLighting);
    expect(drawn.props).toEqual({ preset: 'sunset', background: true });

    renderToStaticMarkup(<R3FNodeRenderer node={node} />);
    expect(envCalls).toEqual([{ preset: 'sunset', background: true }]);
  });

  it('no scene of this service mounts <Environment> any other way', () => {
    const files = componentFiles();
    // Control: the scan really reads the scenes it is meant to guard.
    const names = files.map((file) => relative(SRC, file).replace(/\\/g, '/'));
    for (const scene of [
      'components/SpatialBackground.tsx',
      'components/LiquidBlob.tsx',
      'components/LiquidBlobBackground.tsx',
      'components/LotusCompiledCanvas.tsx',
      'components/MagicMomentPreview.tsx',
      'components/R3FNodeRenderer.tsx',
    ]) {
      expect(names).toContain(scene);
    }

    const bare: string[] = [];
    const importers: string[] = [];
    let fenced = 0;
    for (const file of files) {
      const name = relative(SRC, file).replace(/\\/g, '/');
      // Code only: comments may name <Environment> freely.
      const source = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      const mounts = source.match(/<Environment[\s/>]/g)?.length ?? 0;
      fenced += source.match(/<SceneLighting[\s/>]/g)?.length ?? 0;
      const importsIt = /import\s*\{[^}]*\bEnvironment\b[^}]*\}\s*from\s*['"]@react-three\/drei['"]/.test(source);
      if (name === 'components/R3FNodeRenderer.tsx') {
        // The one allowed mount: inside SceneLighting itself.
        expect(mounts).toBe(1);
        expect(importsIt).toBe(true);
        continue;
      }
      if (mounts > 0) bare.push(`${name} mounts <Environment> ${mounts} time(s) outside SceneLighting`);
      if (importsIt) importers.push(`${name} imports Environment from @react-three/drei`);
    }
    expect(bare).toEqual([]);
    expect(importers).toEqual([]);
    // Six scenes light themselves with a picture today (the preview has two).
    expect(fenced).toBeGreaterThanOrEqual(7);
  });
});
