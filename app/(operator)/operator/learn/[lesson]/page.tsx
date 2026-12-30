import { lessonTitle } from '../../../../title';
import { ConsoleLearn } from '../../../../ui/learn/console';

type Props = { params: Promise<{ lesson: string }> };

export const generateMetadata = async ({ params }: Props) => lessonTitle((await params).lesson);

export default async function Page({ params }: Props) {
  return <ConsoleLearn lesson={(await params).lesson} />;
}
