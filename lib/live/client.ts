import { createClient } from '@supabase/supabase-js';

// Only the public key is used. Database policies enforce access on every request.
export function workspaceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? createClient(url, key) : null;
}
