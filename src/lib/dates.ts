export function daysUntilAnnualDate(dateStr: string): number {
  if (!dateStr) return 999;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 999;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const next = new Date(today.getFullYear(), parts[1] - 1, parts[2]);
  next.setHours(0, 0, 0, 0);
  if (next < today) {
    next.setFullYear(today.getFullYear() + 1);
  }
  return Math.round((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Returns days until an annual Friendversary ONLY if the anniversary date is from a previous year
 * (so adding a new friend today doesn't falsely trigger a "0d Anniv!" on Day 0).
 */
export function daysUntilRealAnniversary(dateStr: string): number {
  if (!dateStr) return 999;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(parts[0], parts[1] - 1, parts[2]);
  start.setHours(0, 0, 0, 0);
  const ageDays = Math.floor((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  if (ageDays < 330) return 999;
  return daysUntilAnnualDate(dateStr);
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return 'Not set';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Now';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
