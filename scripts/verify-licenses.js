#!/usr/bin/env node
// Automated License & Policy Verification Script
// Audits ALL top-level + transitive packages in node_modules and verifies CC-BY-SA-4.0 disclosure.
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const ALLOWED_LICENSES = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Unlicense', 'MIT OR Apache-2.0', 'MIT AND Zlib', 'Zlib'];
const FORBIDDEN_PACKAGES = ['openai', '@anthropic-ai/sdk', '@google/generative-ai', 'google-analytics', 'mixpanel', 'amplitude', 'sentry'];

const nmRoot = path.join(root, 'node_modules');
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const topDeps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });

const report = [];
const allPkgDirs = [];
if (fsSync.existsSync(nmRoot)) {
  for (const ent of fsSync.readdirSync(nmRoot, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    if (ent.name.startsWith('@')) {
      for (const sub of fsSync.readdirSync(path.join(nmRoot, ent.name), { withFileTypes: true })) {
        if (sub.isDirectory()) allPkgDirs.push([`${ent.name}/${sub.name}`, path.join(nmRoot, ent.name, sub.name)]);
      }
    } else {
      allPkgDirs.push([ent.name, path.join(nmRoot, ent.name)]);
    }
  }
}

for (const [depName, depDir] of allPkgDirs) {
  if (FORBIDDEN_PACKAGES.includes(depName)) {
    throw new Error(`POLICY VIOLATION: Forbidden dependency detected: ${depName}`);
  }
  const depPkgPath = path.join(depDir, 'package.json');
  if (!fsSync.existsSync(depPkgPath)) continue;
  const depPkg = JSON.parse(await fs.readFile(depPkgPath, 'utf8'));
  const lic = typeof depPkg.license === 'string' ? depPkg.license : (depPkg.license?.type || 'UNKNOWN');
  const ok = ALLOWED_LICENSES.some(a => lic.includes(a));
  if (!ok) {
    throw new Error(`LICENSE VIOLATION: Dependency ${depName} has unapproved license "${lic}"`);
  }
  report.push({ package: depName, version: depPkg.version, license: lic, topLevel: topDeps.includes(depName), status: 'APPROVED' });
}

const thirdPartyDoc = await fs.readFile(path.join(root, 'docs/THIRD_PARTY_LICENSES.md'), 'utf8');
if (!thirdPartyDoc.includes('CC-BY-SA-4.0')) {
  throw new Error('COMPLIANCE VIOLATION: docs/THIRD_PARTY_LICENSES.md missing CC-BY-SA-4.0 ONNX attribution');
}

console.log(JSON.stringify({ verified: true, policy: 'Free-only, Permissive + Disclosed Asset Licenses', packagesCount: report.length, packages: report }, null, 2));
