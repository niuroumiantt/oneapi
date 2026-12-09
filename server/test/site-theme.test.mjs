import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const web = name => readFileSync(new URL('../../web/' + name, import.meta.url), 'utf8');

test('site locks to cream-orange tokens without palette picker', () => {
  const tokens = web('semifly-tokens.css');
  assert.match(tokens, /--bg:#fffefb/);
  assert.match(tokens, /--accent:#ff4f00/);
  const themeJs = web('personal-theme.js');
  assert.match(themeJs, /dataset\.siteTheme = THEME|dataset\.siteTheme=THEME|siteTheme = ['"]semifly['"]/);
  assert.match(themeJs, /removeItem\(storageKey\)/);
  assert.equal(themeJs.includes('personal-theme-picker'), false);
  assert.equal(themeJs.includes('cool-red'), false);
  assert.match(themeJs, /control:\s*\(\)\s*=>\s*['"]{2}/);
  const palettes = web('personal-palettes.css').trim();
  assert.doesNotMatch(palettes, /data-site-theme="mist"|personal-theme-picker/);
  const index = web('index.html');
  assert.match(index, /semifly-tokens\.css/);
  assert.match(index, /theme-color" content="#fffefb"/);
  const consoleCss = web('console.css');
  assert.match(consoleCss, /#fffefb|#ff4f00/);
  assert.doesNotMatch(consoleCss, /#7a26d9|#7449dc/);
  const brand = web('brand.css');
  assert.match(brand, /#ff4f00/);
  assert.doesNotMatch(brand, /#E43C2F|#d93527/);
});

test('staff workspace and design doc follow cream-orange', () => {
  const ws = readFileSync(new URL('../private/workspace.html', import.meta.url), 'utf8');
  assert.match(ws, /--accent:#ff4f00/);
  assert.doesNotMatch(ws, /--accent:#7449dc/);
  const doc = readFileSync(new URL('../../docs/design/tech-console-visual.md', import.meta.url), 'utf8');
  assert.match(doc, /全部已上线面|semifly-tokens/);
});

test('personal theme tokens are concrete so site-theme mapping cannot cycle empty', () => {
  const personal = web('personal-theme.css');
  // site-theme sets --bg/--accent from --personal-*; personal must not read those back.
  assert.match(personal, /--personal-canvas:#fffefb/);
  assert.match(personal, /--personal-accent:#ff4f00/);
  assert.match(personal, /--personal-ink:#201515/);
  assert.doesNotMatch(personal, /--personal-canvas:\s*var\(--bg/);
  assert.doesNotMatch(personal, /--personal-accent:\s*var\(--accent/);
  assert.doesNotMatch(personal, /--personal-ink:\s*var\(--ink/);
  const site = web('site-theme.css');
  assert.match(site, /--bg:\s*var\(--personal-canvas\)/);
  assert.match(site, /--accent:\s*var\(--personal-accent\)/);
  assert.match(site, /live-auth-help \.live-button|live-button\.quiet/);
});
