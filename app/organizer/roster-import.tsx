'use client';
import { useState, type ChangeEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_CSV_CHARACTERS,
  decodeCsvBytes,
  emptyMapping,
  isLegacyFormat,
  mapRoster,
  mappingProblems,
  planRosterImport,
  readCsv,
  suggestMapping,
  type ColumnMapping,
  type CsvTable,
  type ImportPlan,
  type MappingField,
  type RowProblem,
  type SavedAttendee,
} from '@/lib/live/roster-import';
import './roster-import.css';

type Saved = SavedAttendee & { id: string; withdrawn_at: string | null };
export type ImportedPerson = {
  id: string;
  name: string;
  external_id: string;
  withdrawn_at: string | null;
};
type Step = 'source' | 'mapping' | 'preview';

const fieldLabels: Record<MappingField, string> = {
  externalId: 'Roster ID',
  name: 'Full name',
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Contact email',
};
const statusLabels = {
  new: 'New attendee',
  saved: 'Already saved · skipped',
  saved_email_differs: 'Already saved · skipped',
  withdrawn: 'Withdrawn · restore first',
  name_conflict: 'Different saved name · fix first',
};

/**
 * Upload or paste a roster CSV, confirm which columns hold the roster ID, name and optional email,
 * then preview and confirm. Nothing is saved before the final confirmation, and saved attendees
 * are never changed by an import.
 */
export default function RosterImport({
  db,
  eventId,
  capacity,
  ready,
  onImported,
  onClose,
}: {
  db: SupabaseClient;
  eventId: string;
  capacity: number;
  ready: boolean;
  onImported: (roster: ImportedPerson[], message: string) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>('source'),
    [csv, setCsv] = useState(''),
    [fileName, setFileName] = useState(''),
    [table, setTable] = useState<CsvTable | null>(null),
    [mapping, setMapping] = useState<ColumnMapping>(emptyMapping),
    [ambiguous, setAmbiguous] = useState<MappingField[]>([]),
    [legacy, setLegacy] = useState(false),
    [plan, setPlan] = useState<ImportPlan | null>(null),
    [rowProblems, setRowProblems] = useState<RowProblem[]>([]),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [nameMode, setNameMode] = useState<'full' | 'split'>('full');

  function reset() {
    setStep('source');
    setTable(null);
    setPlan(null);
    setRowProblems([]);
    setNotice('');
  }

  async function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    reset();
    setCsv('');
    try {
      const text = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
      setFileName(file.name);
      read(text);
    } catch (error) {
      setFileName('');
      setNotice(error instanceof Error ? error.message : 'Could not read this file.');
    }
  }

  function read(source: string) {
    setNotice('');
    setPlan(null);
    try {
      const parsed = readCsv(source);
      setTable(parsed);
      if (isLegacyFormat(parsed.headers)) {
        // The original two-column format needs no mapping step.
        const known = {
          ...emptyMapping,
          externalId: parsed.headers.indexOf('external_id'),
          name: parsed.headers.indexOf('name'),
        };
        setLegacy(true);
        setMapping(known);
        void preview(parsed, known);
        return;
      }
      const suggestion = suggestMapping(parsed.headers);
      setLegacy(false);
      setMapping(suggestion.mapping);
      setAmbiguous(suggestion.ambiguous);
      setNameMode(
        suggestion.mapping.name === null &&
          (suggestion.mapping.firstName ?? suggestion.mapping.lastName) !== null
          ? 'split'
          : 'full',
      );
      setStep('mapping');
    } catch (error) {
      setTable(null);
      setNotice(error instanceof Error ? error.message : 'Could not read the CSV.');
    }
  }

  /** Reads the saved roster with emails, so the preview can report differences. */
  async function savedRoster(): Promise<Saved[]> {
    const { data, error } = await db
      .from('attendees')
      .select('id,name,external_id,withdrawn_at,email')
      .eq('event_id', eventId)
      .order('name');
    if (error || !data) throw new Error('Could not check the saved roster. Nothing was imported.');
    return data as Saved[];
  }

  async function preview(source: CsvTable, effective: ColumnMapping) {
    const issues = mappingProblems(effective);
    if (issues.length) {
      setNotice(issues.join(' '));
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const mapped = mapRoster(source, effective);
      const saved = await savedRoster();
      setRowProblems(mapped.problems);
      setPlan(planRosterImport(mapped.entries, saved, capacity));
      setMapping(effective);
      setStep('preview');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not preview this import.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!table || !plan || busy || !ready) return;
    setBusy(true);
    setNotice('Importing…');
    try {
      // Recheck against the current roster; the database also locks capacity and rejects
      // repeated roster IDs atomically, so a retry after a lost response never duplicates anyone.
      const saved = await savedRoster();
      const mapped = mapRoster(table, mapping);
      const fresh = planRosterImport(mapped.entries, saved, capacity);
      const strip = (rows: Saved[]) =>
        rows.map(({ id, name, external_id, withdrawn_at }) => ({
          id,
          name,
          external_id,
          withdrawn_at,
        }));
      if (fresh.problems.length || mapped.problems.length) {
        setRowProblems(mapped.problems);
        setPlan(fresh);
        setNotice('The saved roster changed. Review the updated preview before importing.');
        return;
      }
      if (!fresh.additions.length) {
        onImported(strip(saved), 'All these attendees are already saved. Nothing was changed.');
        return;
      }
      const { data, error } = await db
        .from('attendees')
        .insert(
          fresh.additions.map(({ external_id, name, email }) => ({
            event_id: eventId,
            external_id,
            name,
            ...(email ? { email } : {}),
          })),
        )
        .select('id,name,external_id,withdrawn_at');
      if (error || !data) {
        setPlan(null);
        setStep(legacy ? 'source' : 'mapping');
        setNotice(
          error?.code === 'P0004'
            ? 'This event is archived. Restore it before importing.'
            : 'Import was not confirmed. Preview again: anyone already saved will be skipped, so nobody is added twice.',
        );
        return;
      }
      const emailNote =
        fresh.emailDifferences > 0
          ? ` ${fresh.emailDifferences} saved ${fresh.emailDifferences === 1 ? 'attendee has' : 'attendees have'} a different email in the file; their saved details were kept.`
          : '';
      onImported(
        [...strip(saved), ...(data as ImportedPerson[])],
        `${data.length} attendees imported. ${fresh.skipped} already saved attendees skipped.${emailNote}`,
      );
    } catch {
      setNotice(
        'Connection interrupted. Preview again: anyone already saved will be skipped, so nobody is added twice.',
      );
      setPlan(null);
      setStep(legacy ? 'source' : 'mapping');
    } finally {
      setBusy(false);
    }
  }

  const columnLabel = (index: number) =>
    `Column ${index + 1}: ${table?.headers[index] || '(no header)'}`;
  const duplicateHeaders = table
    ? new Set(
        table.headers.map((h) => h.toLowerCase()).filter((h, i, all) => h && all.indexOf(h) !== i),
      )
    : new Set<string>();
  const picker = (field: MappingField, required: boolean) => (
    <label key={field}>
      {fieldLabels[field]}
      {required ? '' : ' (optional)'}
      <select
        aria-label={`${fieldLabels[field]}${required ? '' : ' (optional)'}`}
        value={mapping[field] ?? ''}
        disabled={busy}
        onChange={(e) =>
          setMapping({
            ...mapping,
            [field]: e.target.value === '' ? null : Number(e.target.value),
          })
        }
      >
        <option value="">{required ? 'Choose a column' : 'Do not import'}</option>
        {table?.headers.map((_, index) => (
          <option key={index} value={index}>
            {columnLabel(index)}
          </option>
        ))}
      </select>
    </label>
  );
  const counts = plan && {
    new: plan.additions.length,
    skipped: plan.skipped,
    blocked: plan.rows.filter((r) => r.status === 'withdrawn' || r.status === 'name_conflict')
      .length,
  };
  const problems = [
    ...rowProblems.map((p) => `Row ${p.row}: ${p.message}`),
    ...(plan?.problems ?? []),
  ];

  return (
    <section className="organizer-space-card roster-import" aria-label="Import a roster">
      <h2>Import a roster</h2>
      {step === 'source' && (
        <>
          <p>
            Choose a CSV saved from a spreadsheet or school system. Any column names and order work;
            you choose which columns hold the roster ID, name and, optionally, a contact email.
            Nothing is saved until you confirm the preview.
          </p>
          <label className="roster-file">
            Roster file (.csv)
            <input
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values"
              disabled={busy || !ready}
              onChange={(e) => void chooseFile(e)}
            />
          </label>
          <details>
            <summary>Or paste CSV text</summary>
            <label>
              Roster CSV
              <textarea
                rows={6}
                maxLength={MAX_CSV_CHARACTERS}
                disabled={busy}
                value={csv}
                onChange={(e) => {
                  setCsv(e.target.value);
                  setFileName('');
                  setNotice('');
                }}
                placeholder={
                  'Student ID,First Name,Last Name,Parent Email\nTEST-002,Fictional,Two,'
                }
              />
            </label>
            <button disabled={busy || !ready || !csv.trim()} onClick={() => read(csv)}>
              Continue with pasted text
            </button>
          </details>
        </>
      )}

      {step === 'mapping' && table && (
        <>
          <p>
            {fileName ? `${fileName}: ` : ''}
            {table.rows.length} {table.rows.length === 1 ? 'row' : 'rows'} and{' '}
            {table.headers.length} columns found. Check which column holds each detail. Only the
            columns you choose are saved; the rest of the file stays on this device.
          </p>
          <div className="roster-columns" aria-label="Columns in this file">
            {table.headers.map((header, index) => {
              const samples = table.rows
                .map((r) => (r.values[index] ?? '').trim())
                .filter(Boolean)
                .slice(0, 3);
              return (
                <div key={index}>
                  <strong>
                    {columnLabel(index)}
                    {duplicateHeaders.has(header.toLowerCase()) && ' (repeated name)'}
                  </strong>
                  <span>{samples.length ? samples.join(' · ') : 'No values'}</span>
                </div>
              );
            })}
          </div>
          {ambiguous.length > 0 && (
            <p className="live-note">
              More than one column could be the{' '}
              {ambiguous.map((field) => fieldLabels[field].toLowerCase()).join(' and ')}. Choose the
              right one below.
            </p>
          )}
          <p className="live-note">
            Suggested choices come from the column names. Check them before continuing.
          </p>
          <div className="roster-mapping">
            {picker('externalId', true)}
            <label>
              Names are in
              <select
                aria-label="Names are in"
                value={nameMode}
                disabled={busy}
                onChange={(e) => setNameMode(e.target.value as 'full' | 'split')}
              >
                <option value="full">One full-name column</option>
                <option value="split">First and last name columns</option>
              </select>
            </label>
            {nameMode === 'full' ? (
              picker('name', true)
            ) : (
              <>
                {picker('firstName', true)}
                {picker('lastName', true)}
              </>
            )}
            {picker('email', false)}
          </div>
          <p className="live-note">
            Contact email is optional and only organizers can see it. It is the address your file
            lists, not a verified guardian contact, and nobody is emailed by importing.
          </p>
          <button
            disabled={busy || !ready}
            onClick={() =>
              void preview(
                table,
                nameMode === 'full'
                  ? { ...mapping, firstName: null, lastName: null }
                  : { ...mapping, name: null },
              )
            }
          >
            {busy ? 'Checking…' : 'Preview import'}
          </button>
          <button className="secondary-button" disabled={busy} onClick={reset}>
            Choose a different file
          </button>
        </>
      )}

      {step === 'preview' && plan && counts && (
        <section aria-label="Import preview">
          <h3>Review before importing</h3>
          <p>
            {counts.new} new · {counts.skipped} already saved and skipped
            {counts.blocked > 0 && ` · ${counts.blocked} need fixing`}
            {rowProblems.length > 0 &&
              ` · ${rowProblems.length} ${rowProblems.length === 1 ? 'row has' : 'rows have'} problems`}
          </p>
          <p>
            Saved attendees are never changed by an import. Importing does not record an agreement,
            grant admission or send any email.
          </p>
          {plan.emailDifferences > 0 && (
            <p className="live-note">
              {plan.emailDifferences} already saved{' '}
              {plan.emailDifferences === 1 ? 'attendee has' : 'attendees have'} a different email in
              this file. Their saved email is kept; change it on their attendee page if needed.
            </p>
          )}
          {problems.length > 0 && (
            <div className="roster-problems" role="alert">
              <h4>Fix these before importing</h4>
              <ul>
                {problems.slice(0, 50).map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
              {problems.length > 50 && <p>And {problems.length - 50} more.</p>}
              <p>
                Correct the file and choose it again
                {legacy ? '' : ', or change the column choices'}. Nothing has been saved.
              </p>
            </div>
          )}
          <ul className="roster-list">
            {plan.rows.map((person) => (
              <li key={person.external_id}>
                <strong>{person.name}</strong>
                <span>
                  {person.row ? `Row ${person.row} · ` : ''}
                  {person.external_id} · {statusLabels[person.status]}
                </span>
                {person.email && person.status === 'new' && (
                  <span>Contact email: {person.email}</span>
                )}
                {person.status === 'saved_email_differs' && (
                  <span>
                    File email {person.email} differs from saved {person.saved_email ?? '(none)'};
                    saved email kept
                  </span>
                )}
              </li>
            ))}
          </ul>
          <button disabled={busy || !ready || problems.length > 0} onClick={() => void confirm()}>
            {busy
              ? 'Importing…'
              : plan.additions.length
                ? `Import ${plan.additions.length} new ${plan.additions.length === 1 ? 'attendee' : 'attendees'}`
                : 'Nothing new to import'}
          </button>
          {!legacy && (
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => {
                setPlan(null);
                setStep('mapping');
                setNotice('');
              }}
            >
              Change column choices
            </button>
          )}
          <button className="secondary-button" disabled={busy} onClick={reset}>
            Choose a different file
          </button>
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
      <button className="secondary-button" disabled={busy} onClick={onClose}>
        Close import
      </button>
    </section>
  );
}
