import { titled } from '../../../title';
import { ThisDevice } from '../../../ui/this-device';

export const generateMetadata = titled('thisDevice');

export default function Page() {
  return <ThisDevice />;
}
