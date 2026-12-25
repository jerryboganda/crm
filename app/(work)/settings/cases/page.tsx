import { titled } from '../../../title';
import { CaseCategories } from '../../../ui/case-categories';

export const generateMetadata = titled('categoriesTitle');

export default function Page() {
  return <CaseCategories />;
}
