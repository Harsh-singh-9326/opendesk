import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('Phase 1A: Open-source governance files & CI workflow exist', () => {
  for (const rel of ['LICENSE', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', '.github/workflows/ci.yml']) {
    const full = path.join(root, rel);
    assert.equal(fs.existsSync(full), true, `Missing governance file: ${rel}`);
    assert.ok(fs.statSync(full).size > 150, `Governance file unexpectedly empty: ${rel}`);
  }
});

test('Phase 1A: OpenDesk UI JS compiles cleanly & includes i18n (en, hi, ar RTL) + WCAG 2.2 AA landmarks', () => {
  const html = fs.readFileSync(path.join(root, 'native-win/ui/index.html'), 'utf8');
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'Missing inline <script> block');
  new vm.Script(m[1], { filename: 'opendesk-ui.js' });

  // WCAG 2.2 AA & Responsive Phone layout markers
  assert.ok(html.includes('class="skip-link"'), 'Missing WCAG skip-to-content link');
  assert.ok(html.includes('role="banner"'), 'Missing ARIA banner landmark');
  assert.ok(html.includes('role="navigation"'), 'Missing ARIA navigation landmark');
  assert.ok(html.includes('role="tablist"'), 'Missing ARIA tablist landmark');
  assert.ok(html.includes('aria-live="polite"'), 'Missing ARIA live toast region');
  assert.ok(html.includes('[data-contrast="high"]'), 'Missing WCAG High-Contrast palette');
  assert.ok(html.includes('@media (max-width: 768px)'), 'Missing mobile phone responsive breakpoint');
  assert.ok(html.includes('class="mobile-nav"'), 'Missing phone bottom toolbar');

  // i18n English, Hindi & Arabic RTL
  assert.ok(html.includes("hi: {"), 'Missing Hindi (hi) locale catalog');
  assert.ok(html.includes('हिन्दी'), 'Missing Hindi label');
  assert.ok(html.includes("dir: 'rtl'"), 'Missing RTL direction for Arabic');
  assert.ok(html.includes('العربية'), 'Missing Arabic label');

  // Zoom & Default Apps UI
  assert.ok(html.includes('id="btn-zoom-in"'), 'Missing status bar zoom control');
  assert.ok(html.includes('/api/associations/set'), 'Missing Default App Manager API hook');
  assert.ok(html.includes('/api/associations/open-windows-settings'), 'Missing Windows Default Apps hook');
});

test('Phase 1A: Native C++ host implements Windows Default App Registry & Capabilities APIs', () => {
  const cpp = fs.readFileSync(path.join(root, 'native-win/ArtOfficeServer.cpp'), 'utf8');
  assert.ok(cpp.includes('OpenDesk.Word'), 'Missing OpenDesk.Word ProgID');
  assert.ok(cpp.includes('OpenDesk.Excel'), 'Missing OpenDesk.Excel ProgID');
  assert.ok(cpp.includes('OpenDesk.Presentation'), 'Missing OpenDesk.Presentation ProgID');
  assert.ok(cpp.includes('OpenDesk.PDF'), 'Missing OpenDesk.PDF ProgID');
  assert.ok(cpp.includes('RegisteredApplications'), 'Missing Windows RegisteredApplications capability registration');
  assert.ok(cpp.includes('SHChangeNotify(SHCNE_ASSOCCHANGED'), 'Missing File Explorer association refresh call');
  assert.ok(cpp.includes('ms-settings:defaultapps'), 'Missing Windows Default Apps deep-link');
  assert.ok(cpp.includes('"/api/associations"'), 'Missing GET /api/associations route');
  assert.ok(cpp.includes('"/api/associations/set"'), 'Missing POST /api/associations/set route');
});
