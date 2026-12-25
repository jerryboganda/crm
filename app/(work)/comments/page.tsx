import { titled } from '../../title';
import { CommentsEmpty } from '../../ui/comments';

export const generateMetadata = titled('comments');

export default function Page() {
  return <CommentsEmpty />;
}
