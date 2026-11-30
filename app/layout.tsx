import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Nightlight | After-prom, all together',
  description: 'An interactive demonstration of simpler after-prom registration, waivers, and event-night check-in.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
