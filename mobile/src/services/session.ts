// Identity is set only from a verified profile. A generation also separates two logins by the same person.
let current = { userId: '', generation: 0 };
export function setSessionOwner(userId = '') {
  current = { userId, generation: current.generation + 1 };
}
export const session = () => current;
export function assertCurrent(captured: ReturnType<typeof session>) {
  if (captured !== current) throw new Error('Account changed. Sign in again.');
}
