import { CommentsFrame } from '../../ui/comments';

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <CommentsFrame>{children}</CommentsFrame>;
}
