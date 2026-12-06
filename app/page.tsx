'use client';

import { useEffect, useRef, useState } from 'react';
import SchoolstubMark from './schoolstub-mark';
import { QRCodeSVG } from 'qrcode.react';
import {
  LayoutDashboard,
  Users,
  ScanLine,
  MessageSquare,
  ClipboardCheck,
  ArrowUpRight,
  ArrowRight,
  Download,
  Search,
  Check,
  ChevronRight,
  CalendarDays,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Ticket,
  WifiOff,
  CircleAlert,
  X,
  Plus,
  BookOpen,
  Printer,
  CheckCheck,
  LogOut,
  Sparkles,
} from 'lucide-react';
import {
  Action,
  Attendee,
  DemoState,
  displayTime,
  initialState,
  parseTicket,
  rosterCSV,
  ticketPayload,
  transition,
} from '@/lib/demo';

type View =
  'Overview' | 'Attendees' | 'Door station' | 'Messages' | 'Family preview' | 'Pilot offer';
const views = [
  ['Overview', LayoutDashboard],
  ['Attendees', Users],
  ['Door station', ScanLine],
  ['Messages', MessageSquare],
  ['Family preview', Ticket],
  ['Pilot offer', BookOpen],
] as const;

export default function Home() {
  const [state, setState] = useState<DemoState>(initialState);
  const [view, setView] = useState<View>('Overview');
  const [filter, setFilter] = useState('All attendees');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('NL-1001');
  const [ticket, setTicket] = useState('NL-1001');
  const [mode, setMode] = useState<'checkin' | 'checkout'>('checkin');
  const [offline, setOffline] = useState(false);
  const [failSMS, setFailSMS] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [familyTab, setFamilyTab] = useState<'Student' | 'Guardian'>('Student');
  const [agreed, setAgreed] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const modalRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!resetOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setResetOpen(false);
      if (event.key === 'Tab') {
        const buttons = modalRef.current?.querySelectorAll<HTMLButtonElement>('button');
        if (!buttons?.length) return;
        const first = buttons[0],
          last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [resetOpen]);

  const person = state.attendees.find((p) => p.id === selected) ?? state.attendees[0];
  const waiting = state.attendees.filter((p) => !p.waiver);
  const inside = state.attendees.filter((p) => p.attendance === 'Checked in');
  const left = state.attendees.filter((p) => p.attendance === 'Checked out');
  const failed = state.messages.filter((m) => m.status === 'Simulated failure');
  const pendingGuests = state.attendees.filter((p) => p.guest === 'Pending');
  const ready = state.attendees.filter(
    (p) => p.waiver && !['Pending', 'Rejected'].includes(p.guest),
  );
  const visible = state.attendees.filter(
    (p) =>
      `${p.name} ${p.id} ${p.guardian}`.toLowerCase().includes(search.toLowerCase()) &&
      (filter === 'All attendees' ||
        (filter === 'Needs agreement' && !p.waiver) ||
        (filter === 'Guest approval' && p.guest === 'Pending') ||
        p.attendance === filter),
  );

  function act(action: Action) {
    const result = transition(state, action);
    setState(result.state);
    setNotice({ ok: result.ok, message: result.message });
  }
  function go(next: View) {
    setView(next);
    setNotice(null);
  }
  function family(id: string, tab: 'Student' | 'Guardian' = 'Guardian') {
    setSelected(id);
    setFamilyTab(tab);
    setAgreed(false);
    go('Family preview');
  }
  function showFilter(value: string) {
    setFilter(value);
    setSearch('');
    go('Attendees');
  }
  function exportRoster() {
    const url = URL.createObjectURL(
      new Blob([rosterCSV(state)], { type: 'text/csv;charset=utf-8;' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'schoolstub-fictional-roster.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
  function register() {
    const id = 'NL-2001';
    act({
      type: 'register',
      person: {
        id,
        name: 'Harper Lane',
        grade: '12',
        guardian: 'Alex Lane',
        waiver: false,
        attendance: 'Not arrived',
        guest: 'Not needed',
      },
    });
    setSelected(id);
    setAgreed(false);
  }
  function reset() {
    setState(initialState());
    setSelected('NL-1001');
    setTicket('NL-1001');
    setOffline(false);
    setFailSMS(false);
    setAgreed(false);
    setSearch('');
    setFilter('All attendees');
    setMode('checkin');
    setFamilyTab('Student');
    setNotice(null);
    setView('Overview');
    setResetOpen(false);
  }

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <a href="/" className="brand" aria-label="Schoolstub home">
          <span className="brandmark">
            <SchoolstubMark size={23} />
          </span>
          schoolstub<span className="brand-dot">.</span>
        </a>
        <div className="workspace">
          <span className="school-icon">S</span>
          <div>
            Summit Grove PTO<small>Fictional demo organization</small>
          </div>
        </div>
        <nav aria-label="Main navigation">
          {views.map(([name, Icon]) => (
            <button
              key={name}
              className={`nav-item ${view === name ? 'active' : ''}`}
              onClick={() => go(name)}
              aria-current={view === name ? 'page' : undefined}
            >
              <Icon size={19} />
              {name}
              {name === 'Messages' && failed.length > 0 && (
                <span className="nav-count">{failed.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-note">
            <Sparkles size={20} />
            <strong>
              A little less logistics.
              <br />A lot more good night.
            </strong>
            <p>
              Built for the people behind
              <br />
              the party.
            </p>
          </div>
          <button className="nav-item" onClick={() => setResetOpen(true)}>
            <RotateCcw size={17} />
            Reset demonstration
          </button>
          <div className="profile">
            <span>BD</span>
            <div>
              Blake Danielson<small>Demo organizer</small>
            </div>
          </div>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="topbar">
          <div className="breadcrumb">
            Your events
            <ChevronRight size={14} />
            <strong>After Hours 2027</strong>
          </div>
          <div className="topbar-actions">
            <a href="/organizer">Organizer sign-in</a>
            <button
              className="icon-button compact-reset"
              aria-label="Reset demonstration"
              onClick={() => setResetOpen(true)}
            >
              <RotateCcw size={15} />
            </button>
            <span className="demo-label">
              <span />
              Interactive demo
            </span>
          </div>
        </header>
        <div className="demo-banner">
          <ShieldCheck size={16} />
          <span>
            Fictional attendees. Simulated messages. No real payments or student data. Changes reset
            on refresh.
          </span>
        </div>
        <main id="main">
          <div className="page-heading">
            <div>
              <p className="page-context">Summit Grove High School · Demonstration</p>
              <h1>{view === 'Overview' ? 'A good night starts here.' : view}</h1>
              <p>
                {
                  {
                    Overview: 'Your after-prom, from the first arrival to the last goodbye.',
                    Attendees: 'One list for tickets, agreements, and recorded attendance.',
                    'Door station': 'A quick check, a warm welcome. Keep the line moving.',
                    Messages: 'See what a guardian would receive, including delivery problems.',
                    'Family preview':
                      'Walk through registration, a digital ticket, and guardian consent.',
                    'Pilot offer': 'A hands-on first season, built around your volunteers.',
                  }[view]
                }
              </p>
            </div>
            {view !== 'Pilot offer' && (
              <button className="button secondary" onClick={exportRoster}>
                <Download size={16} />
                Export demo roster
              </button>
            )}
          </div>

          {notice && (
            <div role="status" className={`notice ${notice.ok ? 'success' : 'error'}`}>
              <span>{notice.ok ? <Check size={18} /> : <CircleAlert size={18} />}</span>
              <p>{notice.message}</p>
              <button aria-label="Dismiss notification" onClick={() => setNotice(null)}>
                <X size={17} />
              </button>
            </div>
          )}

          {view === 'Overview' && (
            <>
              <section className="event-hero">
                <div className="event-copy">
                  <span className="event-tag">The class of 2027’s last big night</span>
                  <h2>
                    After Hours<span>Keep the good night going.</span>
                  </h2>
                  <div className="event-details">
                    <span>
                      <CalendarDays size={16} />
                      April 24, 2027 · 11 pm–3 am
                    </span>
                    <span>
                      <MapPin size={16} />
                      Summit Grove campus · Fictional venue
                    </span>
                  </div>
                  <button className="button light" onClick={() => go('Door station')}>
                    <ScanLine size={18} />
                    Open door station
                    <ArrowRight size={17} />
                  </button>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <div className="orbit orbit-one" />
                  <div className="orbit orbit-two" />
                  <span className="star star-one">✦</span>
                  <span className="star star-two">✦</span>
                  <span className="star star-three">✧</span>
                  <div className="moon-disc" />
                  <div className="admit-stub">
                    <span>One unforgettable night</span>
                    <strong>
                      AFTER
                      <br />
                      HOURS
                    </strong>
                    <div className="stub-bottom">
                      2027<span>✦</span>
                    </div>
                  </div>
                </div>
              </section>
              <div className="stats-grid">
                <Stat
                  label="Registered"
                  value={state.attendees.length}
                  note="Fictional attendees"
                  icon={<Ticket size={19} />}
                  onClick={() => showFilter('All attendees')}
                />
                <Stat
                  label="Recorded inside"
                  value={inside.length}
                  note="Based on admission and exit scans"
                  icon={<Users size={19} />}
                  onClick={() => showFilter('Checked in')}
                />
                <Stat
                  label="Agreements ready"
                  value={`${state.attendees.length - waiting.length}/${state.attendees.length}`}
                  note={`${waiting.length} still need a signature`}
                  icon={<ClipboardCheck size={19} />}
                  onClick={() => showFilter('Needs agreement')}
                />
                <Stat
                  label="Recorded departures"
                  value={left.length}
                  note="Parent notifications simulated"
                  icon={<LogOut size={19} />}
                  onClick={() => showFilter('Checked out')}
                />
              </div>
              <div className="overview-columns">
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <h2>A few things to wrap up</h2>
                      <p>Clear these before the doors open.</p>
                    </div>
                    <span className="badge amber">
                      {waiting.length + pendingGuests.length + failed.length} to review
                    </span>
                  </div>
                  <button className="task-row" onClick={() => showFilter('Needs agreement')}>
                    <span className="task-icon amber">
                      <ClipboardCheck size={20} />
                    </span>
                    <span>
                      <strong>{waiting.length} guardian agreements needed</strong>
                      <small>Send a reminder or preview the signing flow.</small>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                  <button className="task-row" onClick={() => showFilter('Guest approval')}>
                    <span className="task-icon blue">
                      <Users size={20} />
                    </span>
                    <span>
                      <strong>
                        {pendingGuests.length} guest approval{pendingGuests.length === 1 ? '' : 's'}{' '}
                        pending
                      </strong>
                      <small>Review visiting students before admission.</small>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                  <button className="task-row" onClick={() => go('Messages')}>
                    <span className={`task-icon ${failed.length ? 'amber' : 'green'}`}>
                      <MessageSquare size={20} />
                    </span>
                    <span>
                      <strong>
                        {failed.length
                          ? `${failed.length} simulated message failures`
                          : 'Parent messages are ready to preview'}
                      </strong>
                      <small>No real texts are sent in this demonstration.</small>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                  <div className="readiness">
                    <span>
                      <strong>{ready.length}</strong> attendees ready for admission
                    </span>
                    <div className="progress-track">
                      <div style={{ width: `${(ready.length / state.attendees.length) * 100}%` }} />
                    </div>
                  </div>
                </section>
                <section className="panel activity-panel">
                  <div className="panel-title">
                    <div>
                      <h2>The latest at the door</h2>
                      <p>Recorded actions, all in one place.</p>
                    </div>
                    <span className="live-dot" />
                  </div>
                  <div className="activity-list">
                    {state.log.slice(0, 4).map((log) => (
                      <div className="activity-item" key={log.id}>
                        <span className="activity-dot" />
                        <div>
                          <strong>{log.text}</strong>
                          <small>{displayTime(log.time)} · Demo organizer</small>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="quiet-note">
                    <ShieldCheck size={17} />
                    <p>
                      A scan records a moment. It doesn’t track a student’s location or confirm they
                      got home.
                    </p>
                  </div>
                </section>
              </div>
              <button className="walkthrough-strip" onClick={() => family('NL-1002', 'Student')}>
                <span className="task-icon blue">
                  <Ticket size={21} />
                </span>
                <span>
                  <strong>See the night from a family’s side</strong>
                  <small>Try registration, a guardian agreement, and a digital ticket.</small>
                </span>
                <span className="text-link">
                  Open family preview <ArrowUpRight size={17} />
                </span>
              </button>
            </>
          )}

          {view === 'Attendees' && (
            <section className="panel roster-panel">
              <div className="table-tools">
                <label className="search-field">
                  <Search size={18} />
                  <input
                    aria-label="Search attendees"
                    placeholder="Search name or ticket ID"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <label className="select-field">
                  <span className="sr-only">Filter attendees</span>
                  <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                    {[
                      'All attendees',
                      'Needs agreement',
                      'Guest approval',
                      'Not arrived',
                      'Checked in',
                      'Checked out',
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <span className="result-count">{visible.length} attendees</span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Attendee</th>
                      <th>Agreement</th>
                      <th>Guest status</th>
                      <th>Attendance</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="person-cell">
                            <span className={`avatar avatar-${Number(p.id.slice(-1)) % 4}`}>
                              {p.name
                                .split(' ')
                                .map((n) => n[0])
                                .join('')}
                            </span>
                            <div>
                              <strong>{p.name}</strong>
                              <small>
                                {p.id} ·{' '}
                                {p.grade === 'Guest' ? 'Visiting student' : `Grade ${p.grade}`}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${p.waiver ? 'green' : 'amber'}`}>
                            {p.waiver ? <Check size={13} /> : <CircleAlert size={13} />}{' '}
                            {p.waiver ? 'Signed' : 'Needs signature'}
                          </span>
                        </td>
                        <td>
                          {p.guest === 'Not needed' ? (
                            <span className="muted">School student</span>
                          ) : (
                            <span className={`badge ${p.guest === 'Approved' ? 'green' : 'amber'}`}>
                              {p.guest}
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`badge ${p.attendance === 'Checked in' ? 'blue' : 'neutral'}`}
                          >
                            {p.attendance}
                          </span>
                        </td>
                        <td>
                          <div className="row-actions">
                            {!p.waiver && (
                              <button className="small-button" onClick={() => family(p.id)}>
                                Review agreement
                              </button>
                            )}
                            {p.guest === 'Pending' && (
                              <button
                                className="small-button"
                                onClick={() => act({ type: 'approve', id: p.id })}
                              >
                                Approve guest
                              </button>
                            )}
                            <button
                              className="icon-button"
                              aria-label={`Open ticket for ${p.name}`}
                              onClick={() => family(p.id, 'Student')}
                            >
                              <Ticket size={17} />
                            </button>
                            <button
                              className="icon-button"
                              aria-label={`Open door station for ${p.name}`}
                              onClick={() => {
                                setTicket(p.id);
                                setSelected(p.id);
                                go('Door station');
                              }}
                            >
                              <ScanLine size={17} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visible.length === 0 && (
                  <div className="empty">
                    <Search size={28} />
                    <h3>No matching attendees</h3>
                    <p>Try a name, a ticket ID, or a different filter.</p>
                    <button
                      className="button secondary"
                      onClick={() => {
                        setSearch('');
                        setFilter('All attendees');
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                )}
              </div>
              <div className="table-footer">
                Fictional records only. Refreshing the page restores the sample roster.
                <button
                  className="text-link"
                  onClick={() => {
                    showFilter('All attendees');
                    setTimeout(() => window.print(), 100);
                  }}
                >
                  <Printer size={15} />
                  Print roster
                </button>
              </div>
            </section>
          )}

          {view === 'Door station' && (
            <div className="door-layout">
              <section className="panel scanner-panel">
                <div className="panel-title">
                  <div>
                    <h2>Welcome to the door</h2>
                    <p>Confirm identity with the event’s approved ID process.</p>
                  </div>
                  <ScanLine size={23} />
                </div>
                <div className="segmented" aria-label="Scan direction">
                  <button
                    className={mode === 'checkin' ? 'chosen' : ''}
                    onClick={() => setMode('checkin')}
                  >
                    Check in
                  </button>
                  <button
                    className={mode === 'checkout' ? 'chosen' : ''}
                    onClick={() => setMode('checkout')}
                  >
                    Check out
                  </button>
                </div>
                <div className="scan-stage">
                  <div className="scan-corners">
                    <ScanLine size={68} strokeWidth={1} />
                  </div>
                  <strong>Simulate a ticket scan</strong>
                  <p>
                    Use a sample ticket below or paste its QR text.
                    <br />
                    Camera scanning is not enabled in this demo.
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    act({ type: mode, id: parseTicket(ticket), offline, failSMS });
                  }}
                >
                  <label className="form-label" htmlFor="ticket-input">
                    Ticket ID or QR text
                  </label>
                  <input
                    id="ticket-input"
                    className="input"
                    value={ticket}
                    onChange={(e) => setTicket(e.target.value)}
                    placeholder="NL-1001"
                    required
                  />
                  <button className="button primary full" type="submit">
                    <ScanLine size={18} />
                    {mode === 'checkin' ? 'Simulate check-in' : 'Simulate check-out'}
                  </button>
                </form>
                <div className="sample-tickets">
                  <span>Try a sample</span>
                  {[
                    ['NL-1001', 'Maya · ready'],
                    ['NL-1002', 'Eli · missing agreement'],
                    ['NL-1012', 'Finn · guest pending'],
                  ].map(([id, label]) => (
                    <button className="small-button" key={id} onClick={() => setTicket(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </section>
              <div className="door-side">
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <h2>At a glance</h2>
                      <p>The most recent recorded status.</p>
                    </div>
                  </div>
                  <div className="door-count">
                    <strong>{inside.length}</strong>
                    <span>recorded inside</span>
                  </div>
                  <div className="quiet-note">
                    <ShieldCheck size={17} />
                    <p>
                      Staff each exit. A missed exit scan leaves an outdated record. Never treat
                      this count as proof of location.
                    </p>
                  </div>
                </section>
                <section className="panel scenario-panel">
                  <h2>Try the unexpected</h2>
                  <p>Practice the moments that matter.</p>
                  <label className="toggle-row">
                    <span>
                      <WifiOff size={18} />
                      Simulate connection loss
                    </span>
                    <input
                      type="checkbox"
                      checked={offline}
                      onChange={(e) => setOffline(e.target.checked)}
                    />
                  </label>
                  <label className="toggle-row">
                    <span>
                      <MessageSquare size={18} />
                      Fail the next notification
                    </span>
                    <input
                      type="checkbox"
                      checked={failSMS}
                      onChange={(e) => setFailSMS(e.target.checked)}
                    />
                  </label>
                  <p className="hint">
                    Failure simulation stays on until you turn it off. A failed text does not undo a
                    recorded scan.
                  </p>
                  <button className="button secondary full" onClick={exportRoster}>
                    <Download size={16} />
                    Download fallback roster
                  </button>
                </section>
              </div>
            </div>
          )}

          {view === 'Messages' && (
            <div className="messages-layout">
              <section className="panel">
                <div className="panel-title">
                  <div>
                    <h2>Guardian message log</h2>
                    <p>
                      {state.messages.length} simulated messages · No real SMS service connected
                    </p>
                  </div>
                  <span className={`badge ${failed.length ? 'amber' : 'green'}`}>
                    {failed.length ? `${failed.length} need attention` : 'No simulated failures'}
                  </span>
                </div>
                <div className="message-list">
                  {state.messages.map((m) => (
                    <article className="message-item" key={m.id}>
                      <div className="message-avatar">
                        <MessageSquare size={18} />
                      </div>
                      <div className="message-body">
                        <div className="message-head">
                          <strong>{m.guardian}</strong>
                          <time>{displayTime(m.time)}</time>
                        </div>
                        <p>{m.text}</p>
                        <div className="message-status">
                          <span
                            className={`badge ${m.status === 'Simulated failure' ? 'red' : 'green'}`}
                          >
                            {m.status === 'Simulated delivery' && <CheckCheck size={13} />}{' '}
                            {m.status}
                          </span>
                          {m.status === 'Simulated failure' && (
                            <button
                              className="small-button"
                              onClick={() => act({ type: 'retry', id: m.id })}
                            >
                              Simulate retry
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
              <aside className="panel message-guide">
                <span className="task-icon blue">
                  <MessageSquare size={24} />
                </span>
                <h2>Reassurance, without the guesswork.</h2>
                <p>
                  Parents see a recorded arrival or departure, not a claim about where their student
                  is now.
                </p>
                <hr />
                <h3>In a live pilot</h3>
                <p>
                  Guardian contacts and messaging consent must be confirmed. Failed delivery needs
                  an event lead’s attention.
                </p>
                <button className="button secondary full" onClick={() => go('Door station')}>
                  Try a failed notification
                </button>
              </aside>
            </div>
          )}

          {view === 'Family preview' && (
            <div className="family-layout">
              <section className="family-stage">
                <div className="family-toolbar">
                  <div className="segmented">
                    <button
                      className={familyTab === 'Student' ? 'chosen' : ''}
                      onClick={() => setFamilyTab('Student')}
                    >
                      Student
                    </button>
                    <button
                      className={familyTab === 'Guardian' ? 'chosen' : ''}
                      onClick={() => {
                        setFamilyTab('Guardian');
                        setAgreed(false);
                      }}
                    >
                      Guardian
                    </button>
                  </div>
                  <label>
                    <span className="sr-only">Preview attendee</span>
                    <select
                      value={selected}
                      onChange={(e) => {
                        setSelected(e.target.value);
                        setAgreed(false);
                      }}
                    >
                      {state.attendees.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="phone-card">
                  <div className="phone-brand">
                    <SchoolstubMark size={18} />
                    schoolstub.
                  </div>
                  <div className="phone-event">
                    <span>Summit Grove PTO · Demo</span>
                    <h2>After Hours</h2>
                    <p>April 24, 2027 · 11 pm–3 am</p>
                  </div>
                  {familyTab === 'Student' ? (
                    <>
                      <div className="ticket-body">
                        <span className="badge blue">Demonstration ticket</span>
                        <h3>{person.name}</h3>
                        <p>
                          {person.id} ·{' '}
                          {person.grade === 'Guest' ? 'Guest admission' : `Grade ${person.grade}`}
                        </p>
                        <div className="qr">
                          <QRCodeSVG
                            value={ticketPayload(person.id)}
                            size={160}
                            marginSize={3}
                            level="M"
                            title={`Demo QR ticket for ${person.name}`}
                          />
                        </div>
                        <p className="ticket-id">{person.id}</p>
                        <div className={`ticket-note ${person.waiver ? 'green' : 'amber'}`}>
                          <ClipboardCheck size={18} />
                          {person.waiver
                            ? 'Guardian agreement signed'
                            : 'Guardian agreement needed'}
                        </div>
                        {person.guest === 'Pending' && (
                          <p className="hint">Guest approval is also pending.</p>
                        )}
                        <p className="hint">
                          Bring your event-approved ID. This sample ticket cannot be used at a real
                          event.
                        </p>
                      </div>
                      <button
                        className="button primary full"
                        onClick={() => {
                          setTicket(person.id);
                          go('Door station');
                        }}
                      >
                        Use this ticket at the demo door
                      </button>
                    </>
                  ) : (
                    <div className="guardian-body">
                      <span className="badge blue">Guardian preview</span>
                      <h3>A great night for {person.name.split(' ')[0]}.</h3>
                      <p>
                        Hello, {person.guardian}. Please review this sample agreement before the
                        event.
                      </p>
                      <div className="agreement-copy">
                        <strong>Demonstration agreement</strong>
                        <p>
                          This is placeholder text, not a legal waiver. For this fictional event, I
                          acknowledge the admission and departure process and simulated
                          notifications.
                        </p>
                        <p>
                          Recording a departure does not confirm arrival at home. The live event’s
                          organizer must supply and approve actual terms.
                        </p>
                      </div>
                      {person.waiver ? (
                        <div className="signed-state">
                          <Check size={22} />
                          <strong>Demo agreement signed</strong>
                          <span>
                            {person.signedAt
                              ? `Recorded at ${displayTime(person.signedAt)}`
                              : 'Sample signature on file'}
                          </span>
                        </div>
                      ) : (
                        <>
                          <label className="agreement-check">
                            <input
                              type="checkbox"
                              checked={agreed}
                              onChange={(e) => setAgreed(e.target.checked)}
                            />
                            I’m acting as the fictional guardian and acknowledge this demo
                            agreement.
                          </label>
                          <button
                            className="button primary full"
                            disabled={!agreed}
                            onClick={() => act({ type: 'sign', id: person.id })}
                          >
                            Sign demo agreement
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  <div className="phone-footer">
                    <ShieldCheck size={13} />
                    Preview only. No real signature or payment.
                  </div>
                </div>
              </section>
              <aside className="family-guide">
                <span className="step-label">Try the complete journey</span>
                <h2>
                  Less paperwork.
                  <br />
                  More peace of mind.
                </h2>
                <p>Keep the important steps together, from registration to the final departure.</p>
                <ol className="journey">
                  <li>
                    <strong>Register a sample student</strong>
                    <p>
                      Create Harper’s fictional registration and a simulated request to their
                      guardian.
                    </p>
                    <button
                      className="button secondary"
                      onClick={register}
                      disabled={state.attendees.some((p) => p.id === 'NL-2001')}
                    >
                      <Plus size={16} />
                      {state.attendees.some((p) => p.id === 'NL-2001')
                        ? 'Harper registered'
                        : 'Register Harper (demo)'}
                    </button>
                  </li>
                  <li>
                    <strong>Open the Guardian tab</strong>
                    <p>Sign the sample agreement. The roster updates immediately.</p>
                  </li>
                  <li>
                    <strong>Try the door station</strong>
                    <p>Check in, then check out. Open Messages to see both notifications.</p>
                  </li>
                </ol>
                {!person.waiver && (
                  <button
                    className="text-link"
                    onClick={() => act({ type: 'remind', id: person.id })}
                  >
                    <MessageSquare size={16} />
                    Simulate a waiver reminder
                  </button>
                )}
              </aside>
            </div>
          )}

          {view === 'Pilot offer' && (
            <div className="pilot-layout">
              <section className="pilot-main">
                <span className="badge blue">Spring 2027 · Proposed pilot</span>
                <h2>
                  You bring the party.
                  <br />
                  We help with the door.
                </h2>
                <p>
                  Roster setup, private tickets, and confirmed arrival and departure for your event
                  volunteers.
                </p>
                <div className="offer-price">
                  <strong>Free</strong>
                  <span>
                    first pilot event
                    <br />
                    Up to 200 attendees
                  </span>
                </div>
                <ul className="included">
                  {[
                    'Event and attendee setup',
                    'One volunteer training session',
                    'Event-day support plan agreed with your organizer',
                    'Printable and mobile tickets, recorded check-in/out',
                    'A post-event review and export',
                  ].map((s) => (
                    <li key={s}>
                      <Check size={18} />
                      {s}
                    </li>
                  ))}
                </ul>
                <div className="quiet-note">
                  <CircleAlert size={18} />
                  <p>
                    Proposed scope, not a live checkout. Dates, approvals and readiness must be
                    confirmed before a real event. Agreements and ticket sales stay with the
                    organizer’s existing providers; parent texts are not enabled.
                  </p>
                </div>
              </section>
              <aside className="panel pilot-aside">
                <h2>Let’s understand your night first.</h2>
                <p>
                  Our first conversation is about your last event, your volunteers, and what you’d
                  like to make easier.
                </p>
                <ol>
                  <li>Walk through last year’s process.</li>
                  <li>Try this demo together.</li>
                  <li>Confirm the event date and approvals.</li>
                  <li>Agree a written pilot scope.</li>
                </ol>
                <h3>Built around a small first season</h3>
                <p>
                  We’re preparing one free pilot, with no event booked yet. This demonstration is
                  for evaluating the workflow; physical-device and event-readiness checks remain
                  required.
                </p>
                <button className="button primary full" onClick={() => go('Overview')}>
                  Explore the demonstration
                  <ArrowRight size={17} />
                </button>
              </aside>
            </div>
          )}
          <footer className="page-footer">
            <span>
              schoolstub. <span>Good nights, thoughtfully organized.</span>
            </span>
            <span>Prototype v0.1 · All records fictional</span>
          </footer>
        </main>
      </div>
      {resetOpen && (
        <div className="modal-backdrop">
          <section
            ref={modalRef}
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
          >
            <h2 id="reset-title">Start the demo again?</h2>
            <p>
              This clears the fictional registrations, scans, and messages you added in this
              session.
            </p>
            <div className="modal-actions">
              <button className="button secondary" autoFocus onClick={() => setResetOpen(false)}>
                Keep exploring
              </button>
              <button className="button primary" onClick={reset}>
                Reset demo
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  icon,
  onClick,
}: {
  label: string;
  value: string | number;
  note: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="stat" onClick={onClick}>
      <span className="stat-label">
        {label}
        {icon}
      </span>
      <strong>{value}</strong>
      <small>{note}</small>
    </button>
  );
}
