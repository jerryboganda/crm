import { titled } from '../../../title';
import { AgentSettings } from '../../../ui/agent-profile';

export const generateMetadata = titled('agentTitle');

export default function Page() {
  return <AgentSettings />;
}
