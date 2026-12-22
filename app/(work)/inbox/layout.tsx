import { InboxFrame } from '../../ui/inbox';

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <InboxFrame>{children}</InboxFrame>;
}
