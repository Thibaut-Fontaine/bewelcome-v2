export const ROLE_USER = 'ROLE_USER';
export const ROLE_ADMIN = 'ROLE_ADMIN';

/**
 * Mirrors legacy `Member::getRoles()`: every member has ROLE_USER; each
 * volunteer right (bw.right_volunteers with level != 0 joined to bw.rights)
 * grants ROLE_ADMIN_<UPPERCASED RIGHT NAME>; holding any right also grants
 * ROLE_ADMIN for the legacy /admin firewall (specific tool checks still use
 * the individual ROLE_ADMIN_* roles).
 */
export function deriveRoles(rightNames: readonly string[]): string[] {
  const roles: string[] = [ROLE_USER];
  const seen = new Set<string>();
  let hasAdminRight = false;

  for (const raw of rightNames) {
    const name = raw.trim();
    if (name === '') continue;
    const role = `ROLE_ADMIN_${name.toUpperCase()}`;
    if (seen.has(role)) continue;
    seen.add(role);
    roles.push(role);
    hasAdminRight = true;
  }

  if (hasAdminRight) {
    roles.push(ROLE_ADMIN);
  }
  return roles;
}

/** Any-of check; an empty requirement list denies by default. */
export function hasAnyRole(
  memberRoles: readonly string[],
  requiredRoles: readonly string[],
): boolean {
  if (requiredRoles.length === 0) return false;
  return requiredRoles.some((role) => memberRoles.includes(role));
}
