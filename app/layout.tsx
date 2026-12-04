import type { Metadata } from 'next';
import './globals.css';
import ProblemReporter from './problem-reporter';

export const metadata: Metadata = {
  title: 'Schoolstub | School events, organized',
  description:
    'Organizer tools, private tickets and confirmed check-in and checkout for school events.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <ProblemReporter />
      </body>
    </html>
  );
}
