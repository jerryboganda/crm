import { titled } from '../../../title';
import { Answers } from '../../../ui/answers';

export const generateMetadata = titled('answersTitle');

export default function Page() {
  return <Answers />;
}
