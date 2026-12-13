// Computes WCAG 2.2 contrast ratios for every text and UI pair in the tokens. Run: node scripts/contrast.mjs
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../packages/ui/src/tokens.css', import.meta.url), 'utf8');
const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
const read = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const PAIRS = [
  ['text', 'bg', 4.5], ['text', 'surface', 4.5], ['text-muted', 'bg', 4.5], ['text-muted', 'surface', 4.5],
  ['on-accent', 'accent', 4.5], ['accent', 'bg', 3], ['accent', 'surface', 3], ['ok', 'bg', 4.5], ['ok', 'surface', 4.5],
  ['danger', 'bg', 4.5], ['danger', 'surface', 4.5], ['inverse-text', 'inverse-bg', 4.5], ['line-strong', 'bg', 3], ['line-strong', 'surface', 3],
];
let failed = false;
for (const [name, block] of [['light', light], ['dark', dark]]) {
  const t = read(block);
  console.log(`\n${name}`);
  for (const [fg, bg, need] of PAIRS) {
    const r = ratio(t[fg], t[bg]);
    if (r < need) failed = true;
    console.log(`  ${r < need ? 'FAIL' : 'ok  '} ${r.toFixed(2).padStart(5)}:1  --${fg} on --${bg} (needs ${need})`);
  }
}
process.exit(failed ? 1 : 0);
