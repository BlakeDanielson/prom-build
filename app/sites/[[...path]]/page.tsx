import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { headers } from 'next/headers';
import { notFound, permanentRedirect } from 'next/navigation';
import { readPublicSite } from '@/lib/public/data';
import { isPublicHost, normalizeHost, staffLink } from '@/lib/public/routing';
import './public.css';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ path?: string[] }> };
const configured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);
async function context(props: Props) {
  const { path = [] } = await props.params,
    host = (await headers()).get('x-schoolstub-host');
  if (!host || normalizeHost(host) !== host || !isPublicHost(host) || path.length > 1) notFound();
  const site = await readPublicSite(host, path[0] ?? null);
  if (!site) notFound();
  const event = path.length ? site.events[0] : undefined;
  if (path.length && !event) notFound();
  const canonical = `https://${site.hostname}${event ? '/' + event.slug : '/'}`;
  return { site, event, canonical, host, path };
}
export async function generateMetadata(props: Props): Promise<Metadata> {
  if (!configured) return { title: 'School page setup | Schoolstub' };
  const { site, event, canonical } = await context(props);
  const title = event ? `${event.title} · ${site.name}` : site.name;
  return {
    title,
    description: event?.description || site.description,
    alternates: { canonical },
    openGraph: {
      title,
      description: event?.description || site.description,
      url: canonical,
      siteName: site.name,
      images: event?.artwork_url
        ? [{ url: event.artwork_url, alt: event.title }]
        : site.logo_url
          ? [{ url: site.logo_url, alt: site.name }]
          : [],
    },
  };
}
const date = (value: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value + 'T12:00:00Z'));
const status = { published: 'Event information', sold_out: 'Sold out', cancelled: 'Cancelled' };
export default async function PublicPage(props: Props) {
  if (!configured)
    return (
      <main className="school-public">
        <section className="school-hero">
          <p className="school-eyebrow">Schoolstub</p>
          <h1>School pages are being set up.</h1>
          <p>This address is not ready yet. Please contact your organizer for event information.</p>
        </section>
      </main>
    );
  const { site, event, canonical, host, path } = await context(props);
  // An explicit empty fragment prevents browsers carrying a private fragment through a redirect.
  if (host !== site.hostname || (event && path[0] !== event.slug))
    permanentRedirect(canonical + '#');
  return (
    <main className="school-public" style={{ '--school-accent': site.accent } as CSSProperties}>
      <header className="school-header">
        <a className="school-identity" href="/">
          {site.logo_url ? (
            <img src={site.logo_url} alt="" width={52} height={52} referrerPolicy="no-referrer" />
          ) : (
            <span className="school-monogram" aria-hidden="true">
              {site.name.slice(0, 1)}
            </span>
          )}
          <span>{site.name}</span>
        </a>
        <a className="staff-link" href={staffLink(site.id, event?.id)}>
          Staff sign in <span aria-hidden="true">↗</span>
        </a>
      </header>
      {event ? (
        <>
          <a className="school-back" href="/">
            ← All events
          </a>
          <section className="school-event-hero">
            <div>
              <p className="school-eyebrow">
                {site.name} · {status[event.status]}
              </p>
              <h1>{event.title}</h1>
              <p className="school-intro">{date(event.date)}</p>
            </div>
            {event.artwork_url && (
              <img
                className="school-art"
                src={event.artwork_url}
                alt={event.title}
                referrerPolicy="no-referrer"
              />
            )}
          </section>
          <div className="school-event-body">
            <section>
              <h2>About this event</h2>
              <p className="school-copy">
                {event.description || 'More details will be shared by the organizer.'}
              </p>
            </section>
            <aside className="school-details">
              <p className="school-eyebrow">Plan your visit</p>
              <h2>{event.venue}</h2>
              <p>{date(event.date)}</p>
              <hr />
              <strong>
                {event.status === 'cancelled'
                  ? 'This event has been cancelled.'
                  : event.status === 'sold_out'
                    ? 'The organizer has marked this event sold out.'
                    : 'Ticket arrangements'}
              </strong>
              <p>
                Online ticket purchasing is not available here. Contact the organizer for details.
              </p>
              {site.contact_email && (
                <a href={`mailto:${site.contact_email}`}>Contact organizer ↗</a>
              )}
            </aside>
          </div>
        </>
      ) : (
        <>
          <section className="school-hero">
            <p className="school-eyebrow">Together, in good company</p>
            <h1>
              What’s happening at
              <br />
              <span>{site.name}.</span>
            </h1>
            <p className="school-intro">
              {site.description || 'Find event details and plan your next visit.'}
            </p>
          </section>
          <section className="school-events">
            <div className="school-section-heading">
              <h2>Our events</h2>
              <span>{site.events.length} published</span>
            </div>
            {site.events.length ? (
              <div className="school-event-grid">
                {site.events.map((item) => (
                  <a className="school-event-card" href={'/' + item.slug} key={item.id}>
                    {item.artwork_url ? (
                      <img src={item.artwork_url} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      <div className="school-card-art" aria-hidden="true">
                        <span>{new Date(item.date + 'T12:00:00Z').getUTCDate()}</span>
                        <span>
                          {new Intl.DateTimeFormat('en-US', {
                            month: 'short',
                            timeZone: 'UTC',
                          }).format(new Date(item.date + 'T12:00:00Z'))}
                        </span>
                      </div>
                    )}
                    <div className="school-card-copy">
                      <p className="school-eyebrow">{status[item.status]}</p>
                      <h3>{item.title}</h3>
                      <p>{date(item.date)}</p>
                      <p>{item.venue}</p>
                      <strong>
                        View event <span aria-hidden="true">↗</span>
                      </strong>
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <div className="school-empty">
                <h3>Good things are on the way.</h3>
                <p>No events are published right now. Check back for details.</p>
              </div>
            )}
          </section>
        </>
      )}
      <footer className="school-footer">
        <div>
          <strong>{site.name}</strong>
          {site.contact_email && <a href={`mailto:${site.contact_email}`}>Contact organizer</a>}
        </div>
        <a href="https://schoolstub.com">
          Powered by <strong>Schoolstub</strong> ↗
        </a>
      </footer>
    </main>
  );
}
