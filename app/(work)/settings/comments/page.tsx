import { titled } from '../../../title';
import { CommentSettings } from '../../../ui/comment-settings';

export const generateMetadata = titled('commentSettingsTitle');

export default function Page() {
  return <CommentSettings />;
}
