import { agentTopics, readExamples, topicAction } from '../../../../src/ai/topics';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const topic = new URL(request.url).searchParams.get('topic');
    return topic ? readExamples(id, workspace, topic) : agentTopics(id, workspace);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return agentTopics(id, workspace, topicAction.parse(JSON.parse(await rawBody(request))));
  });
}
