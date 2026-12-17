// OpenDesk Sandboxed Plugin SDK & Least-Privilege Runtime Host (Apache-2.0)

export const ALLOWED_PERMISSIONS = new Set([
  'ui:toolbar',
  'document:read',
  'document:transform',
  'storage:local'
]);

export function validatePluginManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') return { valid: false, errors: ['Manifest must be an object'] };
  if (!/^[a-z0-9]+\.[a-z0-9-]+$/.test(manifest.id || '')) errors.push('Invalid plugin id (expected vendor.plugin-name)');
  if (!manifest.name || manifest.name.length < 2) errors.push('Missing plugin name');
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version || '')) errors.push('Invalid semver version');
  if (manifest.apiVersion !== '1.0') errors.push('Unsupported apiVersion (expected 1.0)');
  if (!Array.isArray(manifest.permissions)) {
    errors.push('permissions must be an array');
  } else {
    for (const perm of manifest.permissions) {
      if (!ALLOWED_PERMISSIONS.has(perm)) errors.push(`Disallowed permission: ${perm}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export class PluginHost {
  constructor() {
    this.plugins = new Map();
    this.commands = new Map();
    this.storage = new Map();
  }

  register(manifest, factory) {
    const check = validatePluginManifest(manifest);
    if (!check.valid) throw new Error(`Invalid plugin manifest: ${check.errors.join('; ')}`);
    const granted = new Set(manifest.permissions);

    const requirePerm = (p) => {
      if (!granted.has(p)) throw new Error(`Plugin '${manifest.id}' denied: missing permission '${p}'`);
    };

    const api = Object.freeze({
      registerCommand: (cmdId, handler) => {
        requirePerm('ui:toolbar');
        this.commands.set(`${manifest.id}:${cmdId}`, { pluginId: manifest.id, handler });
      },
      readDocumentText: (doc) => {
        requirePerm('document:read');
        return String(doc?.text || '');
      },
      transformDocumentText: (doc, fn) => {
        requirePerm('document:transform');
        return { ...doc, text: fn(String(doc?.text || '')) };
      },
      localStorageGet: (key) => {
        requirePerm('storage:local');
        return this.storage.get(`${manifest.id}:${key}`);
      },
      localStorageSet: (key, val) => {
        requirePerm('storage:local');
        this.storage.set(`${manifest.id}:${key}`, val);
      }
    });

    const instance = factory(api);
    this.plugins.set(manifest.id, { manifest, instance, active: true });
    if (typeof instance?.activate === 'function') instance.activate();
    return manifest.id;
  }

  executeCommand(fullCmdId, payload) {
    const entry = this.commands.get(fullCmdId);
    if (!entry) throw new Error(`Unknown plugin command: ${fullCmdId}`);
    return entry.handler(payload);
  }

  deactivate(pluginId) {
    const p = this.plugins.get(pluginId);
    if (!p) return false;
    if (typeof p.instance?.deactivate === 'function') p.instance.deactivate();
    for (const [k, v] of this.commands.entries()) {
      if (v.pluginId === pluginId) this.commands.delete(k);
    }
    p.active = false;
    return true;
  }

  list() {
    return Array.from(this.plugins.values()).map(p => ({ ...p.manifest, active: p.active }));
  }
}
