import { titled } from '../../../title';
import { SettingsOverview } from '../../../ui/settings-overview';

export const generateMetadata = titled('settingsOverview');

export default function Page() {
  return <SettingsOverview />;
}
