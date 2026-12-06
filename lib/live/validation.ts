export type EventInput = { name: string; venue: string; event_date: string; capacity: number };
export function validateEvent(input: EventInput): string | null {
  if (!input.name.trim() || input.name.trim().length > 120)
    return 'Enter an event name of up to 120 characters.';
  if (!input.venue.trim() || input.venue.trim().length > 200)
    return 'Enter a venue of up to 200 characters.';
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.event_date) ||
    !Number.isFinite(Date.parse(input.event_date)) ||
    new Date(input.event_date).toISOString().slice(0, 10) !== input.event_date
  )
    return 'Choose a valid event date.';
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 200)
    return 'This pilot workspace supports 1–200 attendees.';
  return null;
}
