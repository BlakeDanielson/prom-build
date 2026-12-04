import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, rosterCSV, parseTicket } from '../lib/demo';

test('an 800-person synthetic roster retains exact arrivals and departures', () => {
  let state = initialState();
  state.attendees = Array.from({ length: 800 }, (_, i) => ({
    id: `SCALE-${i}`,
    name: `Fictional Student ${i}`,
    guardian: `Fictional Guardian ${i}`,
    grade: '12',
    waiver: true,
    attendance: 'Not arrived' as const,
    guest: 'Not needed' as const,
  }));
  state.messages = [];
  state.log = [];
  for (let i = 0; i < 800; i++) {
    const result = transition(state, { type: 'checkin', id: `SCALE-${i}` });
    assert.equal(result.ok, true);
    state = result.state;
  }
  for (let i = 0; i < 200; i++)
    state = transition(state, { type: 'checkout', id: `SCALE-${i}` }).state;
  assert.equal(state.attendees.filter((p) => p.attendance === 'Checked in').length, 600);
  assert.equal(state.attendees.filter((p) => p.attendance === 'Checked out').length, 200);
  assert.equal(state.messages.length, 1000);
  assert.equal(new Set(state.messages.map((m) => m.id)).size, 1000);
  assert.equal(rosterCSV(state).split('\r\n').length, 801);
});

test('registration, waiver, check-in and checkout produce one consistent journey', () => {
  let state = initialState();
  const p = {
    id: 'NL-2001',
    name: 'Harper Lane',
    guardian: 'Alex Lane',
    grade: '12',
    waiver: false,
    attendance: 'Not arrived' as const,
    guest: 'Not needed' as const,
  };
  state = transition(state, { type: 'register', person: p }).state;
  assert.equal(transition(state, { type: 'checkin', id: p.id }).ok, false);
  state = transition(state, { type: 'sign', id: p.id }).state;
  const signed = state.attendees.find((a) => a.id === p.id);
  assert.ok(signed?.signedAt);
  state = transition(state, { type: 'checkin', id: p.id }).state;
  state = transition(state, { type: 'checkout', id: p.id }).state;
  assert.equal(state.attendees.find((a) => a.id === p.id)?.attendance, 'Checked out');
  assert.equal(state.messages.filter((m) => m.attendeeId === p.id).length, 3);
  assert.equal(transition(state, { type: 'checkin', id: p.id }).ok, false);
});

test('duplicate scans and invalid tickets never create messages or mutate input', () => {
  const state = initialState();
  const original = structuredClone(state);
  const entered = transition(state, { type: 'checkin', id: 'NL-1001' }).state;
  const duplicate = transition(entered, { type: 'checkin', id: 'NL-1001' });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.state.messages.length, entered.messages.length);
  assert.deepEqual(state, original);
  const exited = transition(entered, { type: 'checkout', id: 'NL-1001' }).state;
  assert.strictEqual(transition(exited, { type: 'checkout', id: 'NL-1001' }).state, exited);
  assert.strictEqual(transition(state, { type: 'checkin', id: 'INVALID' }).state, state);
});

test('pending and rejected guests cannot enter; approval only applies to pending', () => {
  let state = initialState();
  assert.equal(transition(state, { type: 'checkin', id: 'NL-1012' }).ok, false);
  state = transition(state, { type: 'approve', id: 'NL-1012' }).state;
  assert.equal(transition(state, { type: 'checkin', id: 'NL-1012' }).ok, true);
  state.attendees.find((p) => p.id === 'NL-1012')!.guest = 'Rejected';
  assert.equal(transition(state, { type: 'checkin', id: 'NL-1012' }).ok, false);
  assert.equal(transition(state, { type: 'approve', id: 'NL-1012' }).ok, false);
});

test('offline attempts do not change attendance or enqueue a notification', () => {
  const state = initialState();
  const result = transition(state, { type: 'checkin', id: 'NL-1001', offline: true });
  assert.equal(result.ok, false);
  assert.strictEqual(result.state, state);
});

test('failed SMS preserves attendance and can be retried without another scan', () => {
  const result = transition(initialState(), { type: 'checkin', id: 'NL-1001', failSMS: true });
  assert.equal(result.ok, true);
  assert.equal(result.state.messages[0].status, 'Simulated failure');
  assert.equal(result.state.attendees[0].attendance, 'Checked in');
  const retried = transition(result.state, { type: 'retry', id: result.state.messages[0].id });
  assert.equal(retried.state.messages[0].status, 'Simulated delivery');
  assert.equal(retried.state.messages.length, result.state.messages.length);
});

test('cannot check out before arrival or sign twice', () => {
  const state = initialState();
  assert.equal(transition(state, { type: 'checkout', id: 'NL-1001' }).ok, false);
  assert.equal(transition(state, { type: 'sign', id: 'NL-1001' }).ok, false);
});

test('CSV quotes values and neutralizes spreadsheet formulas', () => {
  const state = initialState();
  state.attendees[0].name = '=HYPERLINK("https://example.com")';
  assert.match(rosterCSV(state), /"'=HYPERLINK\(""https:\/\/example.com""\)"/);
  assert.equal(rosterCSV(state).split('\r\n').length, 13);
  assert.equal(parseTicket(' nightlight-demo:nl-1001 '), 'NL-1001');
});
