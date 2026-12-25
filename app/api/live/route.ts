import { requireUser } from '../../../src/auth';
import { jsonRoute, uuid } from '../../../src/http';
import { countWaiting, follow, type LiveUpdate } from '../../../src/live';
import { requested } from '../../../src/places';
import { requireInbox } from '../../../src/records';
import { keepHere } from '../../../src/routing';

export const dynamic = 'force-dynamic';

const beat = 20_000;
const stays = 60_000;
/** The screen connects again, which also proves the person is still signed in. */
const longest = 10 * 60_000;

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    uuid.parse(workspace);
    const actor = (await requireUser(request)).id;
    await requireInbox(actor, workspace);
    const text = new TextEncoder();
    let close = () => {};
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const write = (value: string) => {
          // A screen that stopped reading would otherwise fill this server's memory.
          if ((controller.desiredSize ?? 0) < -100) return close();
          controller.enqueue(text.encode(value));
        };
        let unfollow = () => {};
        let waiting = 0;
        let open = true;
        const timers: NodeJS.Timeout[] = [];
        close = () => {
          if (!open) return;
          open = false;
          timers.forEach(clearInterval);
          unfollow();
          try {
            controller.close();
          } catch {}
        };
        request.signal.addEventListener('abort', () => close());
        try {
          unfollow = await follow(
            actor,
            workspace,
            (update: LiveUpdate) => write(`data: ${JSON.stringify(update)}\n\n`),
            () => close(),
          );
          waiting = await countWaiting(actor, workspace);
        } catch {
          // The line to the database is down. A stream that ends before `ready` makes the screen say so.
          return close();
        }
        if (!open) return unfollow();
        // A page behind another window asks for nothing, and whoever works beside it is still here.
        const stay = () => void keepHere(workspace, actor).catch(() => {});
        stay();
        // A hidden page loads nothing, so it hears here what came while it had no line.
        write(`event: ready\ndata: ${JSON.stringify({ waiting })}\n\n`);
        timers.push(
          setInterval(() => write('event: beat\ndata: {}\n\n'), beat),
          setInterval(stay, stays),
          setTimeout(() => close(), longest),
        );
      },
      cancel: () => close(),
    });
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  });
}
