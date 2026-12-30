import { titled } from '../../../title';
import { ConsoleLearn } from '../../../ui/learn/console';

export const generateMetadata = titled('learn');

export default function Page() {
  return <ConsoleLearn />;
}
