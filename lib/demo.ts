export type Attendance = 'Not arrived' | 'Checked in' | 'Checked out';
export type GuestApproval = 'Not needed' | 'Pending' | 'Approved' | 'Rejected';
export type Attendee = {
  id: string;
  name: string;
  grade: string;
  guardian: string;
  waiver: boolean;
  signedAt?: string;
  attendance: Attendance;
  guest: GuestApproval;
  lastEvent?: string;
};
export type Message = {
  id: string;
  attendeeId: string;
  guardian: string;
  text: string;
  status: 'Simulated delivery' | 'Simulated failure';
  time: string;
};
export type LogEntry = { id: string; attendeeId: string; text: string; time: string };
export type DemoState = { attendees: Attendee[]; messages: Message[]; log: LogEntry[] };
export type Action =
  | { type: 'register'; person: Attendee }
  | { type: 'sign'; id: string }
  | { type: 'remind'; id: string }
  | { type: 'approve'; id: string }
  | { type: 'checkin' | 'checkout'; id: string; offline?: boolean; failSMS?: boolean }
  | { type: 'retry'; id: string };
export type Result = { state: DemoState; ok: boolean; message: string };

const names = [
  ['Maya Chen', '12', 'Alex Chen'],
  ['Eli Brooks', '11', 'Jordan Brooks'],
  ['Sofia Rivera', '12', 'Taylor Rivera'],
  ['Noah Park', '12', 'Jamie Park'],
  ['Ava Morgan', '11', 'Casey Morgan'],
  ['Leo Bennett', '12', 'Robin Bennett'],
  ['Isla Reed', '11', 'Drew Reed'],
  ['Owen Patel', '12', 'Sam Patel'],
  ['Zoe Foster', '12', 'Lee Foster'],
  ['Luca Hayes', '11', 'Riley Hayes'],
  ['Amara Wells', '12', 'Quinn Wells'],
  ['Finn Walker', 'Guest', 'Avery Walker'],
];

export function initialState(): DemoState {
  return {
    attendees: names.map(([name, grade, guardian], i) => ({
      id: `NL-${String(1001 + i)}`,
      name,
      grade,
      guardian,
      waiver: ![1, 4, 10].includes(i),
      attendance:
        (i >= 2 && i <= 3) || (i >= 5 && i <= 8)
          ? 'Checked in'
          : i === 9
            ? 'Checked out'
            : 'Not arrived',
      guest: grade === 'Guest' ? 'Pending' : 'Not needed',
      lastEvent: i >= 2 && i <= 9 && i !== 4 ? '2027-04-25T05:48:00.000Z' : undefined,
    })),
    messages: [
      {
        id: 'seed-message',
        attendeeId: 'NL-1010',
        guardian: 'Riley Hayes',
        text: 'Luca Hayes was recorded checking out of After Hours at 11:48 PM. This records an exit scan, not arrival at home.',
        status: 'Simulated delivery',
        time: '2027-04-25T05:48:00.000Z',
      },
    ],
    log: [
      {
        id: 'seed-log',
        attendeeId: 'NL-1010',
        text: 'Luca Hayes checked out',
        time: '2027-04-25T05:48:00.000Z',
      },
    ],
  };
}

export const displayTime = (value: string) =>
  new Date(value).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Denver',
  });
export const ticketPayload = (id: string) => `nightlight-demo:${id}`;
export function parseTicket(value: string) {
  return value
    .trim()
    .replace(/^nightlight-demo:/i, '')
    .toUpperCase();
}

export function transition(
  state: DemoState,
  action: Action,
  now = new Date().toISOString(),
): Result {
  const reject = (message: string): Result => ({ state, ok: false, message });
  const next: DemoState = structuredClone(state);
  const eventId = `${now}-${state.log.length}-${state.messages.length}`;
  const log = (id: string, text: string) =>
    next.log.unshift({ id: eventId, attendeeId: id, text, time: now });
  const send = (person: Attendee, text: string, fail = false) =>
    next.messages.unshift({
      id: `msg-${eventId}`,
      attendeeId: person.id,
      guardian: person.guardian,
      text,
      status: fail ? 'Simulated failure' : 'Simulated delivery',
      time: now,
    });
  if (action.type === 'register') {
    if (next.attendees.some((p) => p.id === action.person.id))
      return reject('This demo registration already exists.');
    next.attendees.push(action.person);
    log(action.person.id, `${action.person.name} registered`);
    send(
      action.person,
      `Please review the demonstration agreement for ${action.person.name}. Open the Guardian preview to sign. This is a simulated request.`,
    );
    return {
      state: next,
      ok: true,
      message: 'Demo registration created. A simulated waiver request is ready.',
    };
  }
  if (action.type === 'retry') {
    const msg = next.messages.find((m) => m.id === action.id);
    if (!msg || msg.status !== 'Simulated failure')
      return reject('There is no failed message to retry.');
    msg.status = 'Simulated delivery';
    log(msg.attendeeId, 'Simulated message retry delivered');
    return { state: next, ok: true, message: 'Retry simulated. No real text was sent.' };
  }
  const person = next.attendees.find((p) => p.id === action.id);
  if (!person) return reject('Ticket not found. Check the ID or search the attendee list.');
  if (action.type === 'sign') {
    if (person.waiver) return reject('This agreement has already been signed.');
    person.waiver = true;
    person.signedAt = now;
    log(person.id, `${person.guardian} signed the demo agreement for ${person.name}`);
    return {
      state: next,
      ok: true,
      message: 'Demo agreement signed. Admission readiness updated.',
    };
  }
  if (action.type === 'approve') {
    if (person.guest !== 'Pending') return reject('This guest does not have a pending approval.');
    person.guest = 'Approved';
    log(person.id, `${person.name}: demo guest approval recorded`);
    return { state: next, ok: true, message: 'Guest approved for the demo.' };
  }
  if (action.type === 'remind') {
    if (person.waiver) return reject('No reminder needed. This agreement is signed.');
    send(
      person,
      `Reminder: the demonstration agreement for ${person.name} is still unsigned. Open Guardian preview to complete it.`,
    );
    log(person.id, `Simulated waiver reminder for ${person.name}`);
    return { state: next, ok: true, message: 'Reminder added to simulated messages.' };
  }
  if (action.offline)
    return reject(
      'Scanning unavailable while offline. Use the printed roster; reconcile records when connected. No change or message was recorded.',
    );
  if (action.type === 'checkin') {
    if (person.attendance === 'Checked in')
      return reject('Already checked in. No duplicate message was created.');
    if (person.attendance === 'Checked out')
      return reject('Re-entry is disabled for this demonstration event. Ask the event lead.');
    if (!person.waiver) return reject('Admission paused: a guardian agreement is still needed.');
    if (person.guest === 'Pending' || person.guest === 'Rejected')
      return reject('Admission paused: this guest is not approved.');
    person.attendance = 'Checked in';
  } else {
    if (person.attendance !== 'Checked in')
      return reject(
        person.attendance === 'Checked out'
          ? 'Already checked out. No duplicate message was created.'
          : 'No arrival is recorded. Ask the event lead to reconcile the roster.',
      );
    person.attendance = 'Checked out';
  }
  person.lastEvent = now;
  const verb = action.type === 'checkin' ? 'checking in' : 'checking out';
  send(
    person,
    `${person.name} was recorded ${verb} at After Hours at ${displayTime(now)}. ${action.type === 'checkout' ? 'This records an exit scan, not arrival at home.' : 'This records an admission scan, not continuous location.'}`,
    action.failSMS,
  );
  log(person.id, `${person.name} ${person.attendance.toLowerCase()}`);
  return {
    state: next,
    ok: true,
    message: `${person.name} ${person.attendance.toLowerCase()}.${action.failSMS ? ' Simulated text failed; review Messages.' : ' Parent notification simulated.'}`,
  };
}

export function rosterCSV(state: DemoState) {
  const cell = (value: string) =>
    '"' + (/^[=+@\-\t\r]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
  return [
    [
      'Demo attendee ID',
      'Name (fictional)',
      'Grade',
      'Agreement',
      'Guest approval',
      'Recorded attendance',
      'Last scan (ISO)',
    ],
    ...state.attendees.map((p) => [
      p.id,
      p.name,
      p.grade,
      p.waiver ? 'Signed' : 'Missing',
      p.guest,
      p.attendance,
      p.lastEvent ?? '',
    ]),
  ]
    .map((row) => row.map(cell).join(','))
    .join('\r\n');
}
