import { BadgeTone } from '../components/ui/CoreUI';

export function formatDate(input?: string | Date | null): string {
  if (!input) return '—';
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatShortDate(input?: string | Date | null): string {
  if (!input) return 'No due date';
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatRelativeTime(input?: string | Date | null): string {
  if (!input) return '';
  const d = typeof input === 'string' ? new Date(input) : input;
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatShortDate(d);
}

export function humanize(value?: string | null): string {
  if (!value) return '—';
  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function statusTone(status?: string): BadgeTone {
  switch (status) {
    case 'COMPLETED':
    case 'APPROVED':
    case 'ACTIVE':
    case 'DEPLOYED':
    case 'CONCLUDED':
    case 'PRODUCTION':
      return 'success';
    case 'IN_PROGRESS':
    case 'ACCEPTED':
    case 'ASSIGNED':
    case 'RUNNING':
    case 'STAGING':
    case 'PLANNING':
      return 'primary';
    case 'SUBMITTED_FOR_REVIEW':
    case 'REVIEW':
    case 'PENDING_REVIEW':
    case 'PENDING':
    case 'REVISION_REQUIRED':
    case 'ON_HOLD':
      return 'warning';
    case 'BLOCKED':
    case 'REJECTED':
    case 'CANCELLED':
    case 'FAILED':
    case 'DEACTIVATED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function priorityTone(priority?: string): BadgeTone {
  switch (priority) {
    case 'CRITICAL':
    case 'URGENT':
      return 'danger';
    case 'HIGH':
    case 'IMPORTANT':
      return 'warning';
    case 'MEDIUM':
      return 'primary';
    default:
      return 'neutral';
  }
}

export function isOverdue(deadline?: string | null, status?: string): boolean {
  if (!deadline) return false;
  if (['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD'].includes(status || '')) return false;
  return new Date(deadline).getTime() < Date.now();
}
