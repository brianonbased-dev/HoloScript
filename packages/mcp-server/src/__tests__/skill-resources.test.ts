/**
 * Skill Resource Tests — verify SKILL.md discovery and reading.
 *
 * Uses a fixture directory so the suite does not depend on ~/.claude/skills
 * existing on the host (cloud VMs and CI typically have none).
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listSkillResources, readSkillResource } from '../skill-resources';

describe('skill-resources', () => {
  let fixtureDir: string;

  beforeEach(() => {
    fixtureDir = mkdtempSync(join(tmpdir(), 'skill-resources-fixture-'));
    mkdirSync(join(fixtureDir, 'room'), { recursive: true });
    mkdirSync(join(fixtureDir, 'absorb'), { recursive: true });
    writeFileSync(
      join(fixtureDir, 'room', 'SKILL.md'),
      '# Room skill\n\nCoordinate on the HoloMesh board.\n'
    );
    writeFileSync(
      join(fixtureDir, 'absorb', 'SKILL.md'),
      '# Absorb skill\n\nQuery the local codebase graph.\n'
    );
  });

  afterEach(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('lists local skills with stable ordering', () => {
    const resources = listSkillResources(fixtureDir);
    expect(resources.length).toBeGreaterThan(0);
    // Alphabetically sorted
    for (let i = 1; i < resources.length; i++) {
      expect(resources[i].name >= resources[i - 1].name).toBe(true);
    }
    expect(resources.map((r) => r.name)).toEqual(['absorb', 'room']);
    // Every entry has required fields
    for (const r of resources) {
      expect(r.uri).toMatch(/^skill:\/\//);
      expect(r.name).toBeTruthy();
      expect(r.description).toBeTruthy();
      expect(r.mimeType).toBe('text/markdown');
    }
  });

  it('reads an existing skill resource', () => {
    const resources = listSkillResources(fixtureDir);
    expect(resources.length).toBeGreaterThan(0);
    const first = resources[0];
    const result = readSkillResource(first.uri, fixtureDir);
    expect(result).not.toBeNull();
    expect(result!.mimeType).toBe('text/markdown');
    expect(result!.text.length).toBeGreaterThan(0);
    expect(result!.text).toContain('#');
  });

  it('returns null for unknown resource URIs', () => {
    expect(readSkillResource('skill://nonexistent-skill-12345', fixtureDir)).toBeNull();
    expect(readSkillResource('file:///etc/passwd', fixtureDir)).toBeNull();
    expect(readSkillResource('', fixtureDir)).toBeNull();
  });

  it('rejects traversal attempts', () => {
    expect(readSkillResource('skill://../etc/passwd', fixtureDir)).toBeNull();
    expect(readSkillResource('skill://foo/../bar', fixtureDir)).toBeNull();
  });
});
