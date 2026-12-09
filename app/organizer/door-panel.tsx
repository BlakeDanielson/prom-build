'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ArrowLeft, X } from 'lucide-react';
import QrScanner from './qr-scanner';
import { admissionLabel, admissionStatus } from '@/lib/live/admission';
import {
  attendanceRecoveryKey,
  readPendingAttendance,
  persistPendingAttendance,
  clearPendingAttendance,
  recoveryStorage,
  type PendingAttendance,
} from '@/lib/live/recovery';
import type { SupabaseClient } from '@supabase/supabase-js';
import { problemCode } from '@/lib/live/diagnostics';
import { reportProblem } from '@/lib/live/report';
import {
  accessEnded,
  admissionRejection,
  buzz,
  notATicket,
  parseTicketRefusal,
  statusRejection,
  ticketRejection,
  type DoorRejection,
  type TicketRefusal,
} from '@/lib/live/door-messages';

type Attendee = {
  id: string;
  external_id: string;
  name: string;
  version: number;
  status: 'not_arrived' | 'inside' | 'departed';
  checked_in_at: string | null;
  checked_out_at: string | null;
  admission_status?: string;
};
type Snapshot = {
  event: { name: string; venue: string };
  operator: string;
  attendees: Attendee[];
  as_of: string;
};
type Pending = {
  person: Attendee;
  action: 'check_in' | 'check_out';
  request: string;
  credential?: string;
};
const statusLabel = { not_arrived: 'Not arrived', inside: 'Inside', departed: 'Departed' };
// A failed refresh keeps the last authorized roster on screen for a bounded time. Every save and QR
// lookup is still checked by the database, so stale rows cannot record attendance on their own.
const REFRESH_INTERVAL_MS = 10000;
const RETRY_DELAYS_MS = [2000, 4000, 8000];
const MAX_STALE_MS = 120000;
export default function DoorPanel({
  db,
  eventId,
  token = null,
  organizerId,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  token?: string | null;
  organizerId?: string;
  onLockChange?: (locked: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [query, setQuery] = useState('');
  const [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [online, setOnline] = useState(true);
  const [confirm, setConfirm] = useState<Pending | null>(null),
    [pending, setPending] = useState<Pending | null>(null);
  const [mode, setMode] = useState<'check_in' | 'check_out'>('check_in'),
    [search, setSearch] = useState(false),
    [saved, setSaved] = useState<Pending | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null),
    [recoveryReady, setRecoveryReady] = useState(false),
    [recoveryError, setRecoveryError] = useState('');
  const [recovered, setRecovered] = useState<PendingAttendance | null>(null),
    [recoveryTick, setRecoveryTick] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  // A refused scan stays on screen, large and named, until the next scan or the volunteer clears it.
  const [rejection, setRejection] = useState<DoorRejection | null>(null);
  const reject = useCallback((next: DoorRejection) => {
    setRejection(next);
    setNotice('');
    buzz();
  }, []);
  const lastSuccess = useRef(0),
    failures = useRef(0),
    nextRefresh = useRef(0),
    connectionNotice = useRef(false);
  useEffect(() => {
    let active = true;
    setRecoveryReady(false);
    setRecoveryError('');
    void attendanceRecoveryKey(eventId, token, organizerId)
      .then((key) => {
        if (!active) return;
        const marker = readPendingAttendance(recoveryStorage(token), key, eventId);
        setRecoveryKey(key);
        setRecovered(marker);
        setRecoveryReady(true);
      })
      .catch(() => {
        if (active) {
          setRecoveryError(
            'Recovery storage is unavailable or contains an unreadable request. No new attendance can be saved. Keep this tab and ask the event lead for help.',
          );
          setRecoveryReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [eventId, token, organizerId, recoveryTick]);
  const recoveryBlocked = !recoveryReady || !!recoveryError || !!recovered;
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (confirm || saved || pending || recovered || rejection) resultHeading.current?.focus();
  }, [confirm, saved, !!pending, recovered, rejection]);
  const working = useRef(false),
    alive = useRef(true),
    revision = useRef(0);
  const problem = useCallback(
    (
      area: 'door.refresh' | 'door.lookup' | 'door.save' | 'door.recover' | 'door.storage',
      code: string,
      requestId?: string,
    ) =>
      reportProblem({
        area,
        code,
        role: token ? 'volunteer' : 'organizer',
        online: navigator.onLine,
        eventId,
        requestId,
      }),
    [eventId, token],
  );
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    nextRefresh.current = Date.now() + REFRESH_INTERVAL_MS;
    const drop = (message: string) => {
      failures.current = 0;
      lastSuccess.current = 0;
      setReconnecting(false);
      setSnapshot(null);
      setConfirm(null);
      setSaved(null);
      setRejection(null);
      setQuery('');
      setNotice(message);
    };
    const failed = (code: string) => {
      problem('door.refresh', code);
      // Without a recent authorized roster there is nothing safe to keep showing.
      if (!lastSuccess.current || Date.now() - lastSuccess.current > MAX_STALE_MS) {
        drop('Could not refresh attendance. Check your connection and retry.');
        connectionNotice.current = true;
        return;
      }
      setReconnecting(true);
      // Retry sooner after a failure, then fall back to the normal interval.
      nextRefresh.current =
        Date.now() + (RETRY_DELAYS_MS[failures.current++] ?? REFRESH_INTERVAL_MS);
    };
    try {
      const { data, error } = await db.rpc('door_snapshot', { p_event: eventId, p_token: token });
      if (!alive.current || request !== revision.current) return;
      if (error) {
        // Ended access is never retried or kept on screen.
        if (error.code === '42501') {
          problem('door.refresh', '42501');
          drop(
            'Access is unavailable. Your link may be expired or revoked. Ask the organizer for help.',
          );
        } else failed(problemCode(error));
        return;
      }
      failures.current = 0;
      lastSuccess.current = Date.now();
      setReconnecting(false);
      if (connectionNotice.current) setNotice('');
      connectionNotice.current = false;
      setSnapshot(data);
    } catch {
      if (alive.current && request === revision.current) failed('network');
    }
  }, [db, eventId, token, problem]);
  useEffect(() => {
    alive.current = true;
    const connection = () => {
      setOnline(navigator.onLine);
      if (!navigator.onLine) {
        revision.current++;
        failures.current = 0;
        lastSuccess.current = 0;
        setReconnecting(false);
        setSnapshot(null);
        setConfirm(null);
        setSaved(null);
        setRejection(null);
      }
    };
    connection();
    void refresh();
    const interval = setInterval(() => {
      if (Date.now() >= nextRefresh.current && !working.current && navigator.onLine) void refresh();
    }, 1000);
    window.addEventListener('offline', connection);
    window.addEventListener('online', connection);
    return () => {
      alive.current = false;
      revision.current++;
      clearInterval(interval);
      window.removeEventListener('offline', connection);
      window.removeEventListener('online', connection);
    };
  }, [refresh]);
  useEffect(() => {
    onLockChange?.(busy || !!pending || !!confirm || recoveryBlocked);
  }, [busy, pending, confirm, recoveryBlocked, onLockChange]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (pending || busy || recovered) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending, busy, recovered]);
  async function recover() {
    if (!recovered || !recoveryKey || working.current || !navigator.onLine) return;
    working.current = true;
    revision.current++;
    setBusy(true);
    setNotice('Resolving interrupted attendance…');
    try {
      const { data, error } = await db.rpc(
        recovered.action === 'reconcile' ? 'recover_reconciliation' : 'recover_attendance',
        {
          p_event: eventId,
          p_attendee: recovered.attendeeId,
          p_request: recovered.requestId,
          ...(recovered.action === 'reconcile'
            ? {}
            : { p_action: recovered.action, p_token: token }),
        },
      );
      if (!alive.current) return;
      if (
        error ||
        !data ||
        !['saved', 'cancelled'].includes(data.outcome) ||
        (recovered.action !== 'reconcile' && data.action !== recovered.action)
      ) {
        problem(
          'door.recover',
          error ? problemCode(error) : 'invalid_response',
          recovered.requestId,
        );
        setNotice(
          error?.code === '42501'
            ? 'Recovery access unavailable. Keep this request reference and ask the event lead to reconcile attendance.'
            : 'Recovery not confirmed. Keep this tab and try again when connected.',
        );
        return;
      }
      clearPendingAttendance(recoveryStorage(token), recoveryKey, recovered.requestId);
      setRecovered(null);
      setPending(null);
      setConfirm(null);
      setSaved(null);
      setSearch(false);
      setNotice(
        recovered.action === 'reconcile'
          ? 'Attendance adjustment settled. Refresh and review the current attendance.'
          : data.outcome === 'saved'
            ? `Recovered ${data.action === 'check_in' ? 'check-in' : 'check-out'}: the action was already saved. No duplicate attendance was recorded.`
            : 'The interrupted request did not save and has been cancelled. Scan again or find the attendee to confirm a new action.',
      );
      await refresh();
    } catch {
      problem('door.recover', 'network', recovered.requestId);
      if (alive.current)
        setNotice(
          'Recovery not confirmed or local recovery storage could not be cleared. Keep this tab and retry.',
        );
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function save(attempt: Pending) {
    if (working.current || !navigator.onLine) {
      setNotice('Offline: nothing can be confirmed until you reconnect.');
      return;
    }
    if (recoveryBlocked || !recoveryKey) return;
    try {
      persistPendingAttendance(recoveryStorage(token), recoveryKey, {
        version: 1,
        eventId,
        attendeeId: attempt.person.id,
        action: attempt.action,
        requestId: attempt.request,
      });
    } catch {
      problem('door.storage', 'unavailable');
      setRecoveryError(
        'Could not preserve this request for recovery. Nothing new was sent. Check browser storage and retry setup.',
      );
      return;
    }
    working.current = true;
    revision.current++;
    setBusy(true);
    setConfirm(null);
    setPending(attempt);
    setSaved(null);
    setNotice('Saving attendance…');
    try {
      const { data, error } = await db.rpc(
        attempt.credential ? 'record_ticket_attendance' : 'record_attendance',
        {
          p_event: eventId,
          ...(attempt.credential
            ? { p_credential: attempt.credential }
            : { p_attendee: attempt.person.id }),
          p_action: attempt.action,
          p_expected_version: attempt.person.version,
          p_request: attempt.request,
          p_token: token,
        },
      );
      if (!alive.current) return;
      if (error) {
        problem('door.save', problemCode(error), attempt.request);
        if (['42501', '40001', '22023', '23505', 'P0001', 'P0002', 'P0003'].includes(error.code)) {
          // A rejected retry (for example a now-revoked ticket) cannot disprove the earlier commit.
          if (pending && error.code !== 'P0002') {
            setRecovered({
              version: 1,
              eventId,
              attendeeId: attempt.person.id,
              action: attempt.action,
              requestId: attempt.request,
            });
            setPending(null);
            setNotice(
              'The retry was rejected, but the original save may have completed. Resolve its result before continuing.',
            );
          } else {
            clearPendingAttendance(recoveryStorage(token), recoveryKey, attempt.request);
            setPending(null);
            const name = attempt.person.name;
            if (error.code === 'P0003')
              reject({
                title: 'Withdrawn',
                detail: `${name} was withdrawn from this event by the organizer. Do not admit. Ask the organizer.`,
                person: attempt.person,
              });
            else if (error.code === 'P0001') reject(admissionRejection(attempt.person));
            else if (error.code === '42501') reject(accessEnded);
            else
              setNotice(
                error.code === 'P0002'
                  ? `${name}: this interrupted request was cancelled. Refresh and confirm a new action.`
                  : error.code === '40001'
                    ? `${name}: another device changed this attendee. Review the refreshed status.`
                    : `${name}: this action is not allowed. Review the refreshed status.`,
              );
          }
        } else {
          setNotice(
            `${attempt.person.name}: save not confirmed. Retry this same action to safely check its result.`,
          );
        }
      } else {
        clearPendingAttendance(recoveryStorage(token), recoveryKey, attempt.request);
        setPending(null);
        setSaved(attempt);
        setSearch(false);
        setNotice(
          `${attempt.person.name}: ${data.action === 'check_in' ? 'check-in' : 'check-out'} confirmed${data.outcome === 'replayed' ? ' (already saved)' : ''}. No parent message was sent.`,
        );
      }
      await refresh();
    } catch {
      problem('door.save', 'network', attempt.request);
      if (alive.current)
        setNotice(
          `${attempt.person.name}: save not confirmed. Reconnect and retry this same action.`,
        );
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function scan(credential: string, action: 'check_in' | 'check_out') {
    if (working.current || confirm || pending || recoveryBlocked || !snapshot || !navigator.onLine)
      return;
    working.current = true;
    revision.current++;
    setBusy(true);
    setSaved(null);
    setConfirm(null);
    setRejection(null);
    setNotice('Checking QR ticket…');
    try {
      const { data, error } = await db.rpc('resolve_ticket', {
        p_event: eventId,
        p_credential: credential,
        p_token: token,
      });
      if (!alive.current) return;
      if (error) {
        if (error.code === '22023') {
          // The ticket was refused. Ask why, so the volunteer learns whose ticket it was. An older
          // database without this lookup, or any failure, falls back to the generic refusal.
          let refusal: TicketRefusal | null = null;
          try {
            const explained = await db.rpc('explain_ticket_refusal', {
              p_event: eventId,
              p_credential: credential,
              p_token: token,
            });
            refusal = explained.error ? null : parseTicketRefusal(explained.data);
          } catch {
            refusal = null;
          }
          if (alive.current) reject(ticketRejection(refusal));
        } else if (error.code === '42501') {
          problem('door.lookup', '42501');
          reject(accessEnded);
        } else {
          problem('door.lookup', problemCode(error));
          setNotice('Could not check this ticket. Check your connection and scan it again.');
        }
        return;
      }
      const refused = statusRejection(data, action);
      if (refused) {
        reject(refused);
        return;
      }
      if (action === 'check_in' && admissionStatus(data.admission_status) !== 'cleared') {
        reject(admissionRejection(data));
        return;
      }
      setConfirm({ person: data, action, request: crypto.randomUUID(), credential });
      setNotice('Ticket found. Confirm identity and admission requirements before saving.');
    } catch {
      problem('door.lookup', 'network');
      if (alive.current) setNotice('Could not check ticket. Reconnect and try again.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const attendees = snapshot?.attendees ?? [];
  const recoveredPerson = recovered && attendees.find((p) => p.id === recovered.attendeeId);
  const filtered = attendees.filter((person) =>
    `${person.name} ${person.external_id}`.toLowerCase().includes(query.toLowerCase().trim()),
  );
  return (
    <section className="door-panel" aria-label="Live attendance">
      <div className="door-title">
        <h1>{snapshot?.event.name ?? 'Door scanner'}</h1>
        {snapshot && <p>{snapshot.operator}</p>}
      </div>
      {!online && (
        <p role="alert" className="organizer-space-banner">
          Offline. Attendance cannot be confirmed. Nothing is queued automatically.
        </p>
      )}
      <div className="door-status">
        <span>
          {!snapshot || !online
            ? 'Connection unavailable'
            : reconnecting
              ? 'Reconnecting…'
              : 'Connected'}
        </span>
        {snapshot && <span>{attendees.filter((p) => p.status === 'inside').length} inside</span>}
        <button
          className="text-button"
          disabled={busy || !online || !!pending || !!confirm || recoveryBlocked}
          onClick={() => {
            if (!working.current) void refresh();
          }}
        >
          Refresh attendance
        </button>
      </div>
      {snapshot && online && reconnecting && (
        <p role="status" className="organizer-space-banner">
          Reconnecting… Showing attendance from {new Date(snapshot.as_of).toLocaleTimeString()}.
          Every scan and save is still checked before it counts.
        </p>
      )}
      {notice && (
        <p role="status" className="organizer-space-notice">
          {notice}
        </p>
      )}
      {recoveryBlocked ? (
        <div className="scan-result">
          <h2 ref={resultHeading} tabIndex={-1}>
            Resolve interrupted attendance
          </h2>
          {!recoveryReady ? (
            <p>Checking this tab for an unfinished save…</p>
          ) : recoveryError ? (
            <>
              <p role="alert">{recoveryError}</p>
              <button className="scan-primary" onClick={() => setRecoveryTick((t) => t + 1)}>
                Retry recovery setup
              </button>
            </>
          ) : (
            recovered && (
              <>
                <p>
                  An interrupted{' '}
                  {recovered.action === 'reconcile'
                    ? 'attendance adjustment'
                    : recovered.action === 'check_in'
                      ? 'check-in'
                      : 'check-out'}{' '}
                  {recoveredPerson &&
                    `for ${recoveredPerson.name} (${recoveredPerson.external_id}) `}
                  needs to be resolved before another scan.
                </p>
                <p>
                  Recovery checks whether it saved. If it did not, that request is cancelled so a
                  delayed retry cannot save it later.
                </p>
                <p className="recovery-reference">Request reference: {recovered.requestId}</p>
                <button
                  className="scan-primary"
                  disabled={busy || !online}
                  onClick={() => void recover()}
                >
                  Resolve interrupted save
                </button>
              </>
            )
          )}
        </div>
      ) : pending ? (
        <div className="scan-result">
          <h2 ref={resultHeading} tabIndex={-1}>
            {busy ? 'Saving attendance…' : 'Save not confirmed'}
          </h2>
          <p>
            Unconfirmed {pending.action === 'check_in' ? 'check-in' : 'check-out'} for{' '}
            {pending.person.name}. Resolve this before recording another action.
          </p>
          <button
            className="scan-primary"
            disabled={busy || !online}
            onClick={() => void save(pending)}
          >
            Retry unconfirmed action
          </button>
        </div>
      ) : snapshot ? (
        <>
          {confirm ? (
            <div className="scan-result" role="region" aria-label="Confirm attendance">
              <span className={`live-pill ${confirm.action === 'check_out' ? 'departure' : ''}`}>
                {confirm.action === 'check_in' ? 'Check in' : 'Check out'}
              </span>
              <div className="confirm-person">
                <h2 ref={resultHeading} tabIndex={-1}>
                  {confirm.person.name}
                </h2>
                <p>Roster ID: {confirm.person.external_id}</p>
                <p>Admission: {admissionLabel[admissionStatus(confirm.person.admission_status)]}</p>
                <span className="live-pill">{statusLabel[confirm.person.status]}</span>
              </div>
              <p>
                {confirm.action === 'check_out'
                  ? 'This marks the attendee as departed. Re-entry is disabled.'
                  : admissionStatus(confirm.person.admission_status) === 'cleared'
                    ? 'Organizer cleared admission. Confirm identity before saving.'
                    : 'Check-in blocked. Ask the organizer to review admission requirements.'}
              </p>
              <button
                className={`scan-primary ${confirm.action === 'check_out' ? 'departure-button' : 'success-button'}`}
                disabled={
                  busy ||
                  !online ||
                  (confirm.action === 'check_in' &&
                    admissionStatus(confirm.person.admission_status) !== 'cleared')
                }
                onClick={() => void save(confirm)}
              >
                Confirm {confirm.action === 'check_in' ? 'check-in' : 'check-out'}
              </button>
              <button
                className="scan-primary secondary-button"
                disabled={busy}
                onClick={() => {
                  setConfirm(null);
                  setNotice('');
                }}
              >
                Cancel
              </button>
            </div>
          ) : saved ? (
            <div className="scan-result">
              <div className="saved-mark">
                <Check aria-hidden="true" />
              </div>
              <h2 ref={resultHeading} tabIndex={-1}>
                {saved.person.name}
                <br />
                {saved.action === 'check_in' ? 'checked in' : 'checked out'}
              </h2>
              <p>
                {saved.person.external_id} · {saved.action === 'check_in' ? 'Inside' : 'Departed'}
              </p>
              <button
                className="scan-primary"
                onClick={() => {
                  setSaved(null);
                  setNotice('');
                  setQuery('');
                }}
              >
                Scan next ticket
              </button>
            </div>
          ) : search ? (
            <section className="door-search">
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setSearch(false);
                  setQuery('');
                  setNotice('');
                }}
              >
                <ArrowLeft aria-hidden="true" /> Back to scanner
              </button>
              <h2>Find attendee</h2>
              <label>
                Find attendee by name or roster ID
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                  autoFocus
                />
              </label>
              <ul className="roster-list">
                {filtered.map((person) => (
                  <li key={person.id}>
                    <strong>{person.name}</strong>
                    <span>
                      {person.external_id} · {statusLabel[person.status]}
                    </span>
                    <span>
                      Admission: {admissionLabel[admissionStatus(person.admission_status)]}
                      {person.status === 'not_arrived' &&
                      admissionStatus(person.admission_status) !== 'cleared'
                        ? ' — ask the organizer to review'
                        : ''}
                    </span>
                    {person.checked_in_at && (
                      <span>In: {new Date(person.checked_in_at).toLocaleString()}</span>
                    )}
                    {person.checked_out_at && (
                      <span>Out: {new Date(person.checked_out_at).toLocaleString()}</span>
                    )}
                    {person.status !== 'departed' && (
                      <button
                        disabled={
                          busy ||
                          !online ||
                          (person.status === 'not_arrived' &&
                            admissionStatus(person.admission_status) !== 'cleared')
                        }
                        onClick={() =>
                          setConfirm({
                            person,
                            action: person.status === 'inside' ? 'check_out' : 'check_in',
                            request: crypto.randomUUID(),
                          })
                        }
                      >
                        {person.status === 'inside' ? 'Check out' : 'Check in'} {person.name}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {!filtered.length && <p>No matching attendees.</p>}
            </section>
          ) : rejection ? (
            <div className="scan-result door-rejection" role="alert">
              <div className="rejection-mark">
                <X aria-hidden="true" />
              </div>
              <h2 ref={resultHeading} tabIndex={-1}>
                {rejection.title}
              </h2>
              {rejection.person && (
                <p className="rejection-person">
                  <strong>{rejection.person.name}</strong>
                  <span>Roster ID: {rejection.person.external_id}</span>
                </p>
              )}
              <p>{rejection.detail}</p>
              <button
                className="scan-primary"
                onClick={() => {
                  setRejection(null);
                  setNotice('');
                }}
              >
                Clear and scan next
              </button>
            </div>
          ) : null}
          <p className="scanner-help">
            Last refreshed: {new Date(snapshot.as_of).toLocaleTimeString()} · Refreshes every 10
            seconds
          </p>
        </>
      ) : (
        <p>Attendance is unavailable until a fresh authorized connection succeeds.</p>
      )}
      <div hidden={recoveryBlocked || search || !snapshot}>
        <QrScanner
          disabled={!online || !snapshot || recoveryBlocked || search}
          paused={busy || !!confirm || !!pending || recoveryBlocked || search}
          mode={mode}
          onModeChange={setMode}
          rejected={!!rejection}
          onFind={() => {
            setSearch(true);
            setSaved(null);
            setRejection(null);
            setNotice('');
          }}
          onReject={() => reject(notATicket)}
          onRead={(credential, action) => void scan(credential, action)}
        />
      </div>
      <p className="scanner-help">
        No parent notifications are sent. Organizer clearance and an identity check are required for
        admission.
      </p>
    </section>
  );
}
