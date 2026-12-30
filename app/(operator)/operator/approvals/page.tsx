import { titled } from '../../../title';
import { Approvals } from '../../../ui/platform/approvals';

export const generateMetadata = titled('plApprovals');

export default function Page() {
  return <Approvals />;
}
