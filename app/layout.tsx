import type { Metadata } from 'next';
import './style.css';

export const metadata: Metadata = {
  title: 'Conversation Sales',
  description: 'Manage enquiries, offers and confirmed sales.',
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
