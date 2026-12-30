/** What a tap in the scene window tells the page (utils/tapped.ts). That a real finger lands on the thing is checked in a browser. */
import { describe, expect, it } from 'vitest';
import { Group, Mesh } from 'three';
import { namesTo } from '../utils/tapped';

const named = (name: string) => Object.assign(new Group(), { name });
const mesh = (nodeId: string) => Object.assign(new Mesh(), { userData: { nodeId } });

describe('a tap', () => {
  it('names what the thing is part of, from the scene down, and stops at the window', () => {
    const [page, root, street, lamp, plain, flame] = [named('Page'), new Group(), named('Street'), named('Lamp 2'), new Group(), mesh('Flame')];
    page.add(root.add(street.add(lamp.add(plain.add(flame)))));
    expect(namesTo(flame, root)).toEqual(['Street', 'Lamp 2', 'Flame']);
  });
  it('a thing held by a group of its own name is said once', () => {
    const holder = Object.assign(new Group(), { userData: { nodeId: 'Cup' } });
    const root = new Group().add(named('Kitchen').add(holder.add(mesh('Cup'))));
    expect(namesTo(holder.children[0], root as Group)).toEqual(['Kitchen', 'Cup']);
  });
});
