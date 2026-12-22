import { titled } from '../../title';
import { OperatorConsole } from '../../ui/operator';

export const generateMetadata = titled('operatorConsole');

export default function Page() {
  return <OperatorConsole />;
}
