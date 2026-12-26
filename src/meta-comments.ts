import { z } from 'zod';
import type { CommentPlatform } from './comment-support.ts';
import { metaGraph } from './config.ts';

/** Why Meta did not do it. After `unknown` it may have happened all the same. */
export type CommentRefusal = 'permission' | 'token' | 'gone' | 'repeated' | 'busy' | 'refused' | 'unknown';
export class MetaCommentError extends Error {
  kind: CommentRefusal;
  code: number;
  detail: number | undefined;

  constructor(kind: CommentRefusal, code: number, detail?: number) {
    super(`Meta: ${kind} ${code}`);
    this.kind = kind;
    this.code = code;
    this.detail = detail;
  }
}

const refusal = z.object({
  error: z.looseObject({ code: z.number(), error_subcode: z.number().optional() }),
});
export function reasonOf(status: number, body: unknown) {
  const said = refusal.safeParse(body);
  if (!said.success) return new MetaCommentError(status >= 500 ? 'unknown' : 'refused', status);
  const { code, error_subcode: detail } = said.data.error;
  const kind: CommentRefusal =
    code === 190 || code === 102
      ? 'token'
      : code === 10900
        ? 'repeated'
        : [4, 17, 32, 341, 613].includes(code) || (code >= 80000 && code <= 80014)
          ? 'busy'
          : code === 1 || code === 2 || status >= 500
            ? 'unknown'
            : code === 100 && detail === 33
              ? 'gone'
              : code === 3 || code === 10 || (code >= 200 && code <= 299)
                ? 'permission'
                : 'refused';
  return new MetaCommentError(kind, code, detail);
}

export async function ask<Out>(
  shape: z.ZodType<Out>,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  key: string,
  { query = {}, body }: { query?: Record<string, string>; body?: object } = {},
): Promise<Out> {
  let status: number;
  let said: unknown;
  try {
    const answer = await fetch(`${metaGraph()}/${path}?${new URLSearchParams(query)}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    status = answer.status;
    said = await answer.json();
  } catch {
    throw new MetaCommentError('unknown', 0);
  }
  if (status >= 300) throw reasonOf(status, said);
  const good = shape.safeParse(said);
  if (!good.success) throw new MetaCommentError('unknown', status);
  return good.data;
}

const made = z.object({ id: z.string().min(1).max(100) });
const done = z.looseObject({ success: z.literal(true) });
const at = (id: string) => encodeURIComponent(id);

export type WrittenReply = { id: string; text: string; own: boolean; at: Date };
export type PostLook = { excerpt: string | null; url: string | null; dark: boolean };

/**
 * The parts of Meta's official API that concern comments. Everything else that reaches a customer goes through the
 * message server, which has no comments.
 */
export class MetaComments {
  platform: CommentPlatform;
  page: string;
  /** The account that answers: the Page itself, or its Instagram account. */
  self: string;
  key: string;

  constructor(platform: CommentPlatform, page: string, self: string, key: string) {
    this.platform = platform;
    this.page = page;
    this.self = self;
    this.key = key;
  }

  private get facebook() {
    return this.platform === 'facebook';
  }

  async reply(comment: string, message: string) {
    return (
      await ask(made, 'POST', `${at(comment)}/${this.facebook ? 'comments' : 'replies'}`, this.key, {
        body: { message },
      })
    ).id;
  }

  /** What stands under a comment, newest pages included, so an earlier try can be found. */
  async replies(comment: string): Promise<WrittenReply[]> {
    const found: WrittenReply[] = [];
    let after = '';
    for (let round = 0; round < 10; round++) {
      const fields = this.facebook ? 'id,message,from,created_time' : 'id,text,from,timestamp';
      const page = await ask(
        replyPage,
        'GET',
        `${at(comment)}/${this.facebook ? 'comments' : 'replies'}`,
        this.key,
        { query: { fields, limit: '100', ...(after && { after }) } },
      );
      for (const one of page.data)
        found.push({
          id: one.id,
          text: one.message ?? one.text ?? '',
          own: one.from?.id === this.self,
          at: new Date(one.created_time ?? one.timestamp ?? 0),
        });
      if (!page.paging?.next || !page.paging.cursors?.after) return found;
      after = page.paging.cursors.after;
    }
    return found;
  }

  /** Opens a private chat with the author. Meta takes one for each comment and refuses every other. */
  async privately(comment: string, text: string) {
    return (
      await ask(
        z.looseObject({ message_id: z.string().max(200).optional() }),
        'POST',
        `${at(this.page)}/messages`,
        this.key,
        {
          body: { recipient: { comment_id: comment }, message: { text } },
        },
      )
    ).message_id;
  }

  async hide(comment: string, hidden: boolean) {
    await ask(done, 'POST', at(comment), this.key, {
      body: this.facebook ? { is_hidden: hidden } : { hide: hidden },
    });
  }

  async remove(comment: string) {
    await ask(done, 'DELETE', at(comment), this.key);
  }

  async post(id: string): Promise<PostLook> {
    const post = await ask(
      z.looseObject({
        message: z.string().optional(),
        caption: z.string().optional(),
        permalink_url: z.string().optional(),
        permalink: z.string().optional(),
        is_published: z.boolean().optional(),
      }),
      'GET',
      at(id),
      this.key,
      { query: { fields: this.facebook ? 'message,permalink_url,is_published' : 'caption,permalink' } },
    );
    return {
      excerpt: (post.message ?? post.caption)?.trim().slice(0, 300) || null,
      url: metaLink(post.permalink_url ?? post.permalink),
      dark: post.is_published === false,
    };
  }
}

const replyPage = z.object({
  data: z.array(
    z.looseObject({
      id: z.string().min(1).max(100),
      message: z.string().optional(),
      text: z.string().optional(),
      from: z.looseObject({ id: z.string() }).optional(),
      created_time: z.string().optional(),
      timestamp: z.string().optional(),
    }),
  ),
  paging: z
    .looseObject({
      next: z.string().optional(),
      cursors: z.looseObject({ after: z.string().optional() }).optional(),
    })
    .optional(),
});

/** Only an address on Meta's own sites is shown as "the post". */
export function metaLink(value: unknown) {
  const url = typeof value === 'string' && value.length <= 2000 ? URL.parse(value) : null;
  return url?.protocol === 'https:' && /(^|\.)(facebook|instagram)\.com$/.test(url.hostname)
    ? url.href
    : null;
}
