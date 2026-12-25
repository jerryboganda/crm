/** What a member may do beside answering customers. Each is given to one person, whatever their role. */
export const permissions = ['verify_payments', 'change_targets', 'export_data'] as const;
export type Permission = (typeof permissions)[number];

/** The one answer to "may this person do that?". The owner always may. */
export const can = (member: { role: string; permissions: readonly Permission[] }, permission: Permission) =>
  member.role === 'owner' || member.permissions.includes(permission);

/** What somebody gets with a role, until the owner decides otherwise. */
export const usualPermissions = (role: string): Permission[] =>
  role === 'manager' || role === 'finance' ? ['verify_payments', 'export_data'] : [];
