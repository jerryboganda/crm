import { draftComment } from '../../../../src/ai/comment-drafts';
import { discardDraft, draftAction, draftReply } from '../../../../src/ai/drafts';
import { requireUser } from '../../../../src/auth';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    const action = draftAction.parse(JSON.parse(await rawBody(request)));
    if (action.action === 'draft-comment') return draftComment(id, workspace, action);
    return action.action === 'draft'
      ? draftReply(id, workspace, action)
      : discardDraft(id, workspace, action.draft);
  });
}
