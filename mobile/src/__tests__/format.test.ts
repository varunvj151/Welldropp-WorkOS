import { formatDate, humanize, isOverdue, priorityTone, statusTone } from '../utils/format';

describe('format utilities', () => {
  it('humanizes SCREAMING_SNAKE_CASE values', () => {
    expect(humanize('SUBMITTED_FOR_REVIEW')).toBe('Submitted For Review');
    expect(humanize('COMPUTER_VISION')).toBe('Computer Vision');
    expect(humanize(null)).toBe('—');
  });

  it('maps status and priority tones accurately', () => {
    expect(statusTone('COMPLETED')).toBe('success');
    expect(statusTone('BLOCKED')).toBe('danger');
    expect(statusTone('REVISION_REQUIRED')).toBe('warning');
    expect(priorityTone('CRITICAL')).toBe('danger');
    expect(priorityTone('HIGH')).toBe('warning');
  });

  it('evaluates overdue state while protecting completed and blocked tasks', () => {
    const past = new Date(Date.now() - 86400000 * 2).toISOString();
    const future = new Date(Date.now() + 86400000 * 2).toISOString();
    expect(isOverdue(past, 'IN_PROGRESS')).toBe(true);
    expect(isOverdue(past, 'COMPLETED')).toBe(false);
    expect(isOverdue(past, 'BLOCKED')).toBe(false);
    expect(isOverdue(future, 'IN_PROGRESS')).toBe(false);
  });

  it('formats invalid dates safely', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not-a-date')).toBe('—');
  });
});
