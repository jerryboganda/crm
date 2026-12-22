import { SettingsFrame } from '../../ui/settings';

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <SettingsFrame>{children}</SettingsFrame>;
}
