import { titled } from '../../../../title';
import { PersonResults } from '../../../../ui/reports/results';

export const generateMetadata = titled('resPerson');

export default async function Page({ params }: { params: Promise<{ person: string }> }) {
  return <PersonResults person={decodeURIComponent((await params).person)} />;
}
