import { lessonTitle } from '../../../title';
import { LessonPage } from '../../../ui/learn/player';

type Props = { params: Promise<{ lesson: string }> };

export const generateMetadata = async ({ params }: Props) => lessonTitle((await params).lesson);

export default async function Page({ params }: Props) {
  return <LessonPage id={(await params).lesson} />;
}
