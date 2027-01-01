export function dayBounds(dateIso: string) {
  const midnight = new Date(`${dateIso}T00:00:00`);
  const start = midnight.getTime();
  midnight.setDate(midnight.getDate() + 1);
  return { createdAfter: start - 1, createdBefore: midnight.getTime() };
}
