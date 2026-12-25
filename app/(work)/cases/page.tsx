import { titled } from '../../title';
import { CasesPage } from '../../ui/cases';

export const generateMetadata = titled('cases');

export default function Page() {
  return <CasesPage />;
}
