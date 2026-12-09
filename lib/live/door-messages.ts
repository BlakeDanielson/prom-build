// Door wording for scans that cannot continue. Volunteers are parents with no training, so every
// refusal says whose ticket it was (when the door is allowed to know), what happened and what to do
// next, and nothing in it ever records attendance.
export type DoorPerson = {
  name: string;
  external_id: string;
  status?: 'not_arrived' | 'inside' | 'departed';
  checked_in_at?: string | null;
  checked_out_at?: string | null;
};
export type DoorRejection = {
  title: string;
  detail: string;
  person?: { name: string; external_id: string };
};
export type TicketRefusal = {
  reason: 'replaced' | 'revoked' | 'withdrawn' | 'active' | 'unknown';
  name?: string;
  external_id?: string;
};

export function doorTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '';
}

function who(person: DoorPerson) {
  return { name: person.name, external_id: person.external_id };
}

/** A resolved ticket whose attendance cannot change in the chosen direction. */
export function statusRejection(
  person: DoorPerson,
  action: 'check_in' | 'check_out',
): DoorRejection | null {
  if (person.status === 'departed') {
    const at = doorTime(person.checked_out_at);
    return {
      title: 'Already left',
      detail: `${person.name} checked out${at ? ` at ${at}` : ''}. Re-entry is disabled. No attendance changed.`,
      person: who(person),
    };
  }
  if (action === 'check_in' && person.status === 'inside') {
    const at = doorTime(person.checked_in_at);
    return {
      title: 'Already inside',
      detail: `${person.name} checked in${at ? ` at ${at}` : ''}. No attendance changed.`,
      person: who(person),
    };
  }
  if (action === 'check_out' && person.status === 'not_arrived')
    return {
      title: 'Not checked in',
      detail: `${person.name} has not checked in, so there is nothing to check out. Switch to Check in if they are arriving.`,
      person: who(person),
    };
  return null;
}

/** A resolved, not-yet-arrived ticket whose admission the organizer has not cleared. */
export function admissionRejection(person: DoorPerson): DoorRejection {
  return {
    title: 'Not cleared to enter',
    detail: `Do not admit ${person.name} yet. Ask the organizer to review their admission requirements.`,
    person: who(person),
  };
}

export function parseTicketRefusal(value: unknown): TicketRefusal | null {
  const data = value as TicketRefusal | null;
  if (!data || !['replaced', 'revoked', 'withdrawn', 'active', 'unknown'].includes(data.reason))
    return null;
  if (data.reason === 'unknown' || data.reason === 'active') return { reason: data.reason };
  if (typeof data.name !== 'string' || typeof data.external_id !== 'string') return null;
  return { reason: data.reason, name: data.name, external_id: data.external_id };
}

/** A ticket the database refused. Without an explanation, fall back to the generic refusal. */
export function ticketRejection(refusal: TicketRefusal | null): DoorRejection {
  if (refusal?.name && refusal.external_id) {
    const person = { name: refusal.name, external_id: refusal.external_id };
    if (refusal.reason === 'replaced')
      return {
        title: 'Old ticket',
        detail: `This is an old ticket for ${refusal.name}. It was replaced and no longer works. Ask for the newest ticket, or use Find attendee.`,
        person,
      };
    if (refusal.reason === 'withdrawn')
      return {
        title: 'Withdrawn',
        detail: `${refusal.name} was withdrawn from this event by the organizer. Do not admit. Ask the organizer.`,
        person,
      };
    if (refusal.reason === 'revoked')
      return {
        title: 'Ticket cancelled',
        detail: `The organizer cancelled ${refusal.name}'s ticket. Do not admit. Ask the organizer.`,
        person,
      };
  }
  if (refusal?.reason === 'unknown')
    return {
      title: 'Ticket not recognized',
      detail:
        'This ticket is not on this event’s list. It may be for a different event. Check the ticket, or use Find attendee.',
    };
  return {
    title: 'Ticket not accepted',
    detail:
      'It may be invalid, replaced, cancelled or for another event. Use Find attendee or ask the organizer.',
  };
}

export const notATicket: DoorRejection = {
  title: 'Not a Schoolstub ticket',
  detail: 'This code is not a Schoolstub ticket. Ask for their ticket, or use Find attendee.',
};

export const accessEnded: DoorRejection = {
  title: 'Door access ended',
  detail: 'Your door link may be expired or revoked. Ask the organizer for a new link.',
};

/** Short, strong buzz where the browser supports it (most Android phones; not iPhone Safari). */
export function buzz() {
  try {
    navigator.vibrate?.([180, 90, 180]);
  } catch {
    // Vibration is a courtesy; the on-screen refusal is what counts.
  }
}
