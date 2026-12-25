import { titled } from '../../../title';
import { FieldSettings } from '../../../ui/field-settings';

export const generateMetadata = titled('customerFields');

export default function Page() {
  return <FieldSettings />;
}
