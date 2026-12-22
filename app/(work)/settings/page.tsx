import { titled } from '../../title';
import { MyPreferences } from '../../ui/settings';

export const generateMetadata = titled('preferences');

export default function Page() {
  return <MyPreferences />;
}
