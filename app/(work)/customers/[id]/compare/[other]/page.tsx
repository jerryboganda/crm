import { titled } from '../../../../../title';
import { ComparePeople } from '../../../../../ui/same-person';

export const generateMetadata = titled('compareTitle');

export default async function Page({ params }: { params: Promise<{ id: string; other: string }> }) {
  const { id, other } = await params;
  return <ComparePeople key={`${id}${other}`} id={id} other={other} />;
}
