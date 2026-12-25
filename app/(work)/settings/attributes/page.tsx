import { titled } from '../../../title';
import { AttributeSettings } from '../../../ui/attribute-settings';

export const generateMetadata = titled('attributes');

export default function Page() {
  return <AttributeSettings />;
}
