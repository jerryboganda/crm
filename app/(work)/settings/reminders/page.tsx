import { titled } from '../../../title';
import { Reminders } from '../../../ui/reminders';

export const generateMetadata = titled('reminders');

export default function Page() {
  return <Reminders />;
}
