import { titled } from '../../../title';
import { CommentThread } from '../../../ui/comments';

export const generateMetadata = titled('comments');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CommentThread id={(await params).id} />;
}
