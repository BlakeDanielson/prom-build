import { defineConfig } from 'astro/config';

// Static output. Stylesheets and scripts stay in separate files so the
// Content-Security-Policy in vercel.json can refuse inline code.
export default defineConfig({
  site: 'https://schoolstub.com',
  build: { inlineStylesheets: 'never' },
  devToolbar: { enabled: false },
});
