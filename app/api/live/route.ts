import { requireUser } from '../../../src/auth';
import { jsonRoute, uuid } from '../../../src/http';
import { follow, type LiveUpdate } from '../../../src/live';
import { requested } from '../../../src/places';
import { requireInbox } from '../../../src/records';

export const dynamic = 'force-dynamic';

const beat = 20_000;
/** The browser connects again by itself, which also proves the person is still signed in. */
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
        write('retry: 3000\n\n');
        unfollow = await follow(
          actor,
          workspace,
          (update: LiveUpdate) => write(`data: ${JSON.stringify(update)}\n\n`),
          () => close(),
        );
        if (!open) return unfollow();
        write('event: ready\ndata: {}\n\n');
        timers.push(
          setInterval(() => write(': beat\n\n'), beat),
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
