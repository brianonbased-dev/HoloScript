/** Small line drawings for moves, by name. A name that is not here gets a star, so it is never a hole. */
const HEAD = (x: number, y: number) => `M${x - 2} ${y}a2 2 0 1 0 4 0a2 2 0 1 0 -4 0`;
const ICONS: Readonly<Record<string, string>> = {
  walk: `${HEAD(13, 4)}M12 8l-1 6 3 3 1 5M11 14l-3 8M12 8l-4 2-1 3M12 8l3 3 3 1`,
  run: `${HEAD(15, 4)}M13 8l-3 5 4 3-1 6M10 13l-2 3H4M13 8L9 7 6 10M13 8l3 4h3`,
  jump: `${HEAD(12, 5)}M12 8v6M12 14l-4 2 1 4M12 14l4 2-1 4M12 10L7 7M12 10l5-3M5 22h14`,
  crouch: `${HEAD(14, 8)}M13 11l-4 3 5 3-1 5M9 14l-3 4 1 4M13 12l4 3M4 22h16`,
  prone: `${HEAD(19, 14)}M16 16l-6 1-7 2M15 16l2 4M10 17l3 3M3 22h18`,
  stand: `${HEAD(12, 4)}M12 7v8M12 15l-3 7M12 15l3 7M12 9l-4 4M12 9l4 4`,
  fly: `${HEAD(12, 9)}M12 12v6M12 13C9 9 6 8 2 9c2 4 5 6 10 6M12 13c3-4 6-5 10-4-2 4-5 6-10 6`,
  land: 'M12 3v12M7 11l5 5 5-5M4 21h16',
  up: 'M12 20V5M5 12l7-7 7 7',
  down: 'M12 4v15M5 12l7 7 7-7',
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11V4a1.5 1.5 0 0 1 3 0v7V5.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2.500-4a1.500 1.500 0 0 1 2.500-1.500L8 15',
  hands: 'M4 12v5a4 4 0 0 0 4 4M4 12a1.500 1.500 0 0 1 3 0l1 3M20 12v5a4 4 0 0 1-4 4M20 12a1.500 1.500 0 0 0-3 0l-1 3M8 7a4 3 0 0 1 8 0v2H8z',
  look: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  behind: `${HEAD(12, 9)}M8 20v-3a4 4 0 0 1 8 0v3M3 7V3h4M21 7V3h-4M3 17v4h4M21 17v4h-4`,
  over: 'M12 3v4M8 5h8M5 17l7-3 7 3-7 4zM5 13l7-3 7 3M12 7v3',
  inside: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  ways: 'M12 21V9M12 13L5 8V4M12 13l7-5V4M3 6l2-2 2 2M17 6l2-2 2 2M10 5l2-2 2 2M12 3v6',
  home: 'M10 5l-6 6 6 6M4 11h10a6 6 0 0 1 6 6v2',
  lock: 'M6 11h12v10H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 15v2',
  check: 'M5 13l4 4L19 7',
  more: 'M5 12v.01M12 12v.01M19 12v.01',
  spot: 'M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11zM12 8a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
  crab: 'M7 14a5 3.500 0 1 0 10 0a5 3.500 0 1 0-10 0M7 13L4 11V7l2 2M17 13l3-2V7l-2 2M8 17l-3 3M16 17l3 3M10.500 10V8M13.500 10V8',
  coconut: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M10 8v.01M14 8v.01M12 11v.01',
  door: 'M6 22V3h12v19M3 22h18M14 12v1',
  swim: `${HEAD(17, 8)}M4 14l6-5 5 5M2 18c2-2 4-2 6 0s4 2 6 0 4-2 6 0`,
  stop: 'M6 6h12v12H6z',
  help: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 18v.01',
};
const STAR = 'M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z';

export function iconOf(name: string, size: number): SVGSVGElement {
  const made = (tag: string, all: Record<string, string>) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(all)) element.setAttribute(key, value);
    return element;
  };
  const svg = made('svg', { viewBox: '0 0 24 24', width: String(size), height: String(size), fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  svg.append(made('path', { d: Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : STAR }));
  return svg as SVGSVGElement;
}
