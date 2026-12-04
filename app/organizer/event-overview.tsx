'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import AttendanceHistory from './attendance-history';
import { admissionStatus } from '@/lib/live/admission';
export default function EventOverview({
  db,
  eventId,
  roster,
  capacity,
  onAttendees,
  onTeam,
}: {
  db: SupabaseClient;
  eventId: string;
  roster: { id: string; name: string; external_id: string }[];
  capacity: number;
  onAttendees: () => void;
  onTeam: () => void;
}) {
  const [counts, setCounts] = useState<number[] | null>(null),
    [asOf, setAsOf] = useState(''),
    [passes, setPasses] = useState<number | null>(null),
    [tick, setTick] = useState(0),
    [uncleared, setUncleared] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    let revision = 0;
    async function load() {
      const request = ++revision;
      try {
        const [attendance, access] = await Promise.all([
          db.rpc('door_snapshot', { p_event: eventId }),
          db.from('volunteer_passes').select('expires_at,revoked_at').eq('event_id', eventId),
        ]);
        if (!alive || request !== revision) return;
        if (attendance.error) {
          setCounts(null);
          setUncleared(null);
          setAsOf('');
        } else {
          const people = attendance.data.attendees as {
            status: string;
            admission_status?: string;
          }[];
          setUncleared(
            people.filter(
              (p) =>
                p.status === 'not_arrived' && admissionStatus(p.admission_status) !== 'cleared',
            ).length,
          );
          setCounts(
            ['inside', 'not_arrived', 'departed'].map(
              (status) => people.filter((p) => p.status === status).length,
            ),
          );
          setAsOf(attendance.data.as_of);
        }
        setPasses(
          access.error
            ? null
            : access.data.filter(
                (p) => !p.revoked_at && new Date(p.expires_at).getTime() > Date.now(),
              ).length,
        );
      } catch {
        if (alive && request === revision) {
          setCounts(null);
          setUncleared(null);
          setPasses(null);
          setAsOf('');
        }
      }
    }
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [db, eventId, tick]);
  return (
    <>
      <div className="live-counts" aria-label="Attendance counts">
        {['Inside now', 'Not arrived', 'Departed'].map((label, i) => (
          <div key={label}>
            <strong>{counts ? counts[i] : '—'}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div className="live-subline">
        <span>
          {roster.length} attendees on the roster · Limit {capacity}
        </span>
        <span>
          {asOf ? `Updated ${new Date(asOf).toLocaleTimeString()}` : 'Attendance unavailable'}{' '}
          <button className="text-button" onClick={() => setTick((t) => t + 1)}>
            Refresh overview
          </button>
        </span>
      </div>
      <div className="live-grid">
        <section className="organizer-space-card">
          <h2>Your event essentials</h2>
          <div className="essential-row">
            <div>
              <strong>Attendees</strong>
              <p>
                {roster.length} saved of {capacity} available places
              </p>
            </div>
            <button className="text-button" onClick={onAttendees}>
              View attendees
            </button>
          </div>
          <div className="essential-row">
            <div>
              <strong>Volunteer access</strong>
              <p>
                {passes === null
                  ? 'Access status unavailable'
                  : `${passes} active ${passes === 1 ? 'pass' : 'passes'}`}
              </p>
            </div>
            <button className="text-button" onClick={onTeam}>
              Manage team
            </button>
          </div>
          <div className="essential-row">
            <div>
              <strong>Admission readiness</strong>
              <p>
                {uncleared === null
                  ? 'Readiness unavailable'
                  : `${uncleared} not-yet-arrived attendees need clearance`}
              </p>
            </div>
            <button className="text-button" onClick={onAttendees}>
              Review attendees
            </button>
          </div>
          <div className="essential-row">
            <div>
              <strong>Tickets</strong>
              <p>Manage each ticket from its attendee.</p>
            </div>
            <button className="text-button" onClick={onAttendees}>
              Open roster
            </button>
          </div>
          <p className="live-note">
            Clear each attendee after reviewing the event’s requirements. A ticket alone does not
            grant admission.
          </p>
        </section>
        <section className="organizer-space-card">
          <AttendanceHistory
            db={db}
            eventId={eventId}
            roster={roster}
            expanded
            limit={5}
            key={tick}
          />
        </section>
      </div>
    </>
  );
}
