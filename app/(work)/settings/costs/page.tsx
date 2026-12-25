import { titled } from '../../../title';
import { MessageCosts } from '../../../ui/costs';

export const generateMetadata = titled('costsTitle');

export default function Page() {
  return <MessageCosts />;
}
