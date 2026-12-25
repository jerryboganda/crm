import { titled } from '../../../../title';
import { PersonShifts } from '../../../../ui/shift-team';

export const generateMetadata = titled('shiftTeamTitle');

export default async function Page({ params }: { params: Promise<{ person: string }> }) {
  return <PersonShifts person={decodeURIComponent((await params).person)} />;
}
