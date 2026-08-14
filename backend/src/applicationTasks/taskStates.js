export const applicationTaskStatuses = ['QUEUED', 'PREPARING', 'READY', 'RUNNING', 'PAUSED', 'NEEDS_INPUT', 'READY_FOR_REVIEW', 'FAILED', 'CANCELLED'];
export const activeApplicationTaskStatuses = new Set(['QUEUED', 'PREPARING', 'READY', 'RUNNING', 'PAUSED', 'NEEDS_INPUT', 'READY_FOR_REVIEW']);

const transitions = {
  QUEUED: new Set(['RUNNING', 'CANCELLED', 'FAILED']),
  PREPARING: new Set(['READY', 'FAILED', 'CANCELLED']),
  READY: new Set(['RUNNING', 'CANCELLED']),
  RUNNING: new Set(['PAUSED', 'NEEDS_INPUT', 'READY_FOR_REVIEW', 'FAILED', 'CANCELLED']),
  PAUSED: new Set(['READY', 'CANCELLED', 'FAILED']),
  NEEDS_INPUT: new Set(['READY', 'CANCELLED', 'FAILED']),
  READY_FOR_REVIEW: new Set(['READY', 'CANCELLED']),
  FAILED: new Set(['READY', 'CANCELLED']),
  CANCELLED: new Set()
};

export function assertTaskTransition(from, to) {
  if (from === to) return;
  if (!transitions[from]?.has(to)) throw Object.assign(new Error(`Invalid application task transition: ${from} to ${to}.`), { statusCode: 409 });
}
