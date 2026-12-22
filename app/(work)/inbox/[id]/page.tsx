import { titled } from '../../../title';
import { Conversation } from '../../../ui/conversation';

export const generateMetadata = titled('inbox');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Conversation id={(await params).id} />;
}
