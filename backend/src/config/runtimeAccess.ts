export function requireRestrictedNetwork(verification: string | undefined) {
  if (verification !== 'restricted-egress-v1') throw Error('Atlas network approval missing');
}

// Verify the authenticated session before any business operation or job.
export function requireApplicationRole(result: {
  authInfo?: { authenticatedUserRoles?: {role: string; db: string}[] };
}) {
  const roles = result.authInfo?.authenticatedUserRoles;
  if (!Array.isArray(roles) || roles.length !== 1 ||
      roles[0]?.role !== 'readWrite' || roles[0].db !== 'varunvj151_db_user') {
    throw new Error('A database-scoped WorkOS runtime account is required');
  }
}
