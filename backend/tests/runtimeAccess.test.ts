import { expect, it } from 'vitest';
import { requireApplicationRole } from '../src/config/runtimeAccess';

it('accepts only a scoped application role, including when several roles are returned', () => {
  const scoped = { role: 'readWrite', db: 'varunvj151_db_user' };
  const elevated = { role: 'atlasAdmin', db: 'admin' };
  const check = (...roles: typeof scoped[]) =>
    requireApplicationRole({authInfo: {authenticatedUserRoles: roles}});
  expect(() => check(scoped)).not.toThrow();
  expect(() => check()).toThrow();
  expect(() => check(elevated)).toThrow();
  expect(() => check(scoped, elevated)).toThrow();
  expect(() => check({...scoped, db:'other'})).toThrow();
  expect(() => requireApplicationRole({})).toThrow();
});
