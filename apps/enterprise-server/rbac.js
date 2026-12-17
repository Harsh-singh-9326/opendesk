// Role-Based Access Control (RBAC) for OpenDesk Enterprise Server
export const ROLES = {
  admin: [
    'documents:read', 'documents:write', 'documents:resolve',
    'backups:manage', 'users:manage', 'audit:read', 'sso:manage', 'plugins:manage', 'metrics:read'
  ],
  editor: [
    'documents:read', 'documents:write', 'documents:resolve', 'backups:manage'
  ],
  viewer: [
    'documents:read'
  ],
  auditor: [
    'documents:read', 'audit:read', 'metrics:read'
  ]
};

export function hasPermission(role, permission) {
  const perms = ROLES[role];
  return Array.isArray(perms) && perms.includes(permission);
}

export function isValidRole(role) {
  return Object.prototype.hasOwnProperty.call(ROLES, role);
}
