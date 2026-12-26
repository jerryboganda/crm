import { titled } from '../../../title';
import { Paper } from '../../../ui/paper';

export const generateMetadata = titled('filePage');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Paper id={(await params).id} />;
}
