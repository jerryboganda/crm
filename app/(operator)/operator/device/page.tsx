import { titled } from '../../../title';
import { ConsoleDevice } from '../../../ui/operator';

export const generateMetadata = titled('thisDevice');

export default function Page() {
  return <ConsoleDevice />;
}
