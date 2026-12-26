import { titled } from '../../../title';
import { AgentTestPage } from '../../../ui/agent-tests';

export const generateMetadata = titled('agentTestTitle');

export default function Page() {
  return <AgentTestPage />;
}
