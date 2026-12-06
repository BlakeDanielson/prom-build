// Loaded only by the local Playwright server, never by application builds/deployments.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url === 'https://nightlight-test.supabase.co/rest/v1/rpc/public_site_page') {
    const { p_hostname: host, p_slug: slug } = JSON.parse(init.body);
    const school =
      host === 'maple.schoolstub.test' || host === 'old-maple.schoolstub.test'
        ? 'Maple'
        : host === 'birch.schoolstub.test'
          ? 'Birch'
          : null;
    if (!school || (slug && !['concert', 'old-concert'].includes(slug))) return Response.json(null);
    const id = school === 'Maple' ? '1' : '2';
    return Response.json({
      id: `30000000-0000-0000-0000-00000000000${id}`,
      name: `${school} School · Fictional`,
      description: 'A place to come together. Explore events from our fictional school community.',
      accent: school === 'Maple' ? '#28574b' : '#593d68',
      logo_url: null,
      contact_email: 'organizer@example.test',
      hostname: `${school.toLowerCase()}.schoolstub.test`,
      events: [
        {
          id: `20000000-0000-0000-0000-00000000000${id}`,
          slug: 'concert',
          title: `${school} Spring Concert`,
          description:
            'Join our fictional community for an evening of music. Doors open at 6 pm. Please contact the organizer for ticket arrangements.',
          artwork_url: null,
          status: 'published',
          date: '2027-04-30',
          venue: `${school} Community Hall`,
        },
      ],
    });
  }
  return originalFetch(input, init);
};
