#!/usr/bin/env node
// Automated License & Policy Verification Script
// Ensures zero GPL/LGPL/AGPL dependencies, zero paid AI SDKs, and zero ad/telemetry SDKs.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const ALLOWED_LICENSES = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Unlicense', 'MIT OR Apache-2.0'];
const FORBIDDEN_PACKAGES = ['openai', '@anthropic-ai/sdk', '@google/generative-ai', 'google-analytics', 'mixpanel', 'amplitude', 'sentry'];

const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });

const report = [];
for (const dep of deps) {
  if (FORBIDDEN_PACKAGES.includes(dep)) {
    throw new Error(`POLICY VIOLATION: Forbidden dependency detected: ${dep}`);
  }
  const depPkgPath = path.join(root, 'node_modules', dep, 'package.json');
  const depPkg = JSON.parse(await fs.readFile(depPkgPath, 'utf8'));
  const lic = typeof depPkg.license === 'string' ? depPkg.license : (depPkg.license?.type || 'UNKNOWN');
  const ok = ALLOWED_LICENSES.some(a => lic.includes(a));
  if (!ok) {
    throw new Error(`LICENSE VIOLATION: Dependency ${dep} has unapproved license "${lic}"`);
  }
  report.push({ package: dep, version: depPkg.version, license: lic, status: 'APPROVED' });
}

console.log(JSON.stringify({ verified: true, policy: 'Free-only, Permissive Licenses Only', packages: report }, null, 2));
