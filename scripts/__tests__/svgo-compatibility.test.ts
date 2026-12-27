import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

it('preserves child and sibling selectors through Astro’s SVG optimizer', () => {
  // Exercise the css-select > domutils override through the actual Astro dependency.
  const load = createRequire(import.meta.url);
  const { optimize } = createRequire(load.resolve('astro/package.json'))('svgo');
  const input = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">',
    '<style>g > path:first-child {fill:red} g > path + path {fill:blue} .other {fill:lime}</style>',
    '<g><path d="M0 0h5v5H0z"/><path d="M10 0h5v5h-5z"/></g></svg>',
  ].join('');
  const { data } = optimize(input, { multipass: true });
  expect(data).toContain('fill:red');
  expect(data).toContain('fill:#00f');
  expect(data).not.toContain('lime');
});
