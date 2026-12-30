// Identity is set only from a verified profile. A generation also separates two logins by the same person.
let current = { userId: '', generation: 0 };
export function setSessionOwner(userId = '') {
  current = { userId, generation: current.generation + 1 };
}
export const session = () => current;
export function assertCurrent(captured: ReturnType<typeof session>) {
  if (captured !== current) throw new Error('Account changed. Sign in again.');
}

export function screenAccess(loading: boolean, user: { role: string; mustChangePassword?: boolean } | null) {
  const ready = !loading && !!user && !user.mustChangePassword;
  const admin = ready && user.role === 'ADMIN';
  const worker = ready && user.role === 'WORKER';
  return { admin, worker, shared: admin || worker };
}
