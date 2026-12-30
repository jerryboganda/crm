import { requireOperator } from '../../../../../../../src/operators';
import { ClientError, jsonRoute, rawBody } from '../../../../../../../src/http';
import { requested } from '../../../../../../../src/places';
import { noteRefusal } from '../../../../../../../src/platform/management/audit';
import { decide, decisionShape } from '../../../../../../../src/platform/management/proposals';

export const dynamic = 'force-dynamic';

/** A person in the console decides. A program's token opens nothing here, whatever else comes with it. */
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    if (request.headers.has('authorization')) {
      await noteRefusal({
        actor: { id: 'unknown', kind: 'assistant' },
        action: 'api.decide_proposal',
        outcome: 'denied',
        reason: 'humanOnly',
      });
      throw new ClientError(403, 'humanOnly');
    }
    const { brand } = await requested(request, true);
    if (brand) throw new ClientError(404, 'missing');
    const person = await requireOperator(request);
    const input = decisionShape.parse(JSON.parse(await rawBody(request)));
    return decide(person, request.headers, (await context.params).id, input);
  });
}
