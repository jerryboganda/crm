import { titled } from '../../../title';
import { OperatorPlans } from '../../../ui/operator-plans';

export const generateMetadata = titled('opsPlans');

export default function Page() {
  return <OperatorPlans />;
}
