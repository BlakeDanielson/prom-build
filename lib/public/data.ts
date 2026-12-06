import { cache } from 'react';
export type PublicEvent = {
  id: string;
  slug: string;
  title: string;
  description: string;
  artwork_url: string | null;
  status: 'published' | 'sold_out' | 'cancelled';
  date: string;
  venue: string;
};
export type PublicSite = {
  id: string;
  name: string;
  description: string;
  accent: string;
  logo_url: string | null;
  contact_email: string | null;
  hostname: string;
  events: PublicEvent[];
};
// Request-scoped React memoization only. Never share responses between hosts or cache publication.
export const readPublicSite = cache(
  async (host: string, slug: string | null): Promise<PublicSite | null> => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    try {
      const response = await fetch(`${url}/rest/v1/rpc/public_site_page`, {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_hostname: host, p_slug: slug }),
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  },
);
