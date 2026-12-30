import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Letter = {
  id: string;
  mailbox: string;
  subject: string;
  from: { address: string; name?: string };
  to: string[];
  cc: string[];
  html: string;
  conversationId: string;
  internetMessageId: string;
  headers: { name: string; value: string }[];
  files: { name: string; contentType: string; bytes: Buffer }[];
  isDraft: boolean;
  /** Set on a letter that lies in the inbox. */
  at?: Date;
};

const address = (value: string, name?: string) => ({
  emailAddress: { address: value, ...(name && { name }) },
});

/**
 * The parts of Microsoft's sign-in and of Graph mail that the app uses. `rights` names the mailboxes that the person who
 * signs in may open.
 */
export async function fakeMicrosoft(rights: string[]) {
  const letters: Letter[] = [];
  const sent: Letter[] = [];
  const codes = new Map<string, { challenge: string; redirect: string; client: string }>();
  const refreshKeys = new Set<string>();
  let revoked = false;
  let next = 1;
  let url = '';

  const shown = (letter: Letter) => ({
    id: letter.id,
    isDraft: letter.isDraft,
    subject: letter.subject,
    from: address(letter.from.address, letter.from.name),
    toRecipients: letter.to.map((one) => address(one)),
    ccRecipients: letter.cc.map((one) => address(one)),
    body: { contentType: 'html', content: letter.html },
    conversationId: letter.conversationId,
    internetMessageId: letter.internetMessageId,
    hasAttachments: letter.files.length > 0,
    internetMessageHeaders: letter.headers,
  });
  const blank = (mailbox: string, fields: Partial<Letter>): Letter => {
    const id = `letter-${next++}`;
    return {
      id,
      mailbox,
      subject: '',
      from: { address: mailbox },
      to: [],
      cc: [],
      html: '',
      conversationId: `conversation-${next++}`,
      internetMessageId: `<${id}@graph.example.test>`,
      headers: [],
      files: [],
      isDraft: true,
      ...fields,
    };
  };

  function token(form: URLSearchParams): [number, object] {
    if (form.get('client_secret') !== 'graph-client-secret') return [401, { error: 'invalid_client' }];
    if (form.get('grant_type') === 'authorization_code') {
      const code = codes.get(form.get('code') ?? '');
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      if (!code || code.challenge !== challenge || code.redirect !== form.get('redirect_uri'))
        return [400, { error: 'invalid_grant' }];
      codes.delete(form.get('code')!);
      revoked = false;
    } else if (revoked || !refreshKeys.has(form.get('refresh_token') ?? ''))
      return [400, { error: 'invalid_grant' }];
    const refresh = `refresh-${next++}`;
    refreshKeys.add(refresh);
    return [200, { access_token: `access-${next++}`, refresh_token: refresh, expires_in: 1 }];
  }

  function graph(method: string, at: URL, body: any): [number, unknown] {
    const found = /^\/v1\.0\/users\/([^/]+)(\/.*)$/.exec(at.pathname);
    if (!found) return [404, {}];
    const [mailbox, path] = [decodeURIComponent(found[1]), found[2]];
    if (!rights.includes(mailbox)) return [403, { error: { code: 'ErrorAccessDenied' } }];
    const mine = letters.filter((one) => one.mailbox === mailbox);
    if (path === '/mailFolders/inbox') return [200, { id: 'inbox' }];
    if (path === '/mailFolders/inbox/messages/delta') {
      const from = Number(at.searchParams.get('seen') ?? 0);
      const since = /receivedDateTime ge (\S+)/.exec(at.searchParams.get('$filter') ?? '')?.[1];
      const inbox = mine.filter((one) => one.at && (!since || one.at >= new Date(since)));
      return [
        200,
        {
          value: inbox
            .slice(from)
            .reverse()
            .map(({ id }) => ({ id })),
          '@odata.deltaLink': `${url}${at.pathname}?seen=${inbox.length}`,
        },
      ];
    }
    if (path === '/messages' && method === 'POST') {
      const made = blank(mailbox, {
        subject: body.subject,
        html: body.body.content,
        to: body.toRecipients.map((one: any) => one.emailAddress.address),
        cc: (body.ccRecipients ?? []).map((one: any) => one.emailAddress.address),
      });
      letters.push(made);
      return [201, { ...shown(made) }];
    }
    const one = /^\/messages\/([^/]+)(\/.*)?$/.exec(path);
    const letter = mine.find(({ id }) => id === decodeURIComponent(one?.[1] ?? ''));
    if (!letter) return [404, {}];
    const rest = one![2] ?? '';
    if (rest === '' && method === 'GET') return [200, shown(letter)];
    if (rest === '' && method === 'PATCH') {
      if (body.body) letter.html = body.body.content;
      if (body.toRecipients) letter.to = body.toRecipients.map((to: any) => to.emailAddress.address);
      if (body.ccRecipients) letter.cc = body.ccRecipients.map((to: any) => to.emailAddress.address);
      if (body.subject) letter.subject = body.subject;
      return [200, shown(letter)];
    }
    if (rest === '/createReply') {
      const made = blank(mailbox, {
        subject: `RE: ${letter.subject}`,
        to: [letter.from.address],
        conversationId: letter.conversationId,
        html: `<blockquote>${letter.html}</blockquote>`,
        headers: [{ name: 'In-Reply-To', value: letter.internetMessageId }],
      });
      letters.push(made);
      return [201, shown(made)];
    }
    if (rest === '/attachments' && method === 'GET')
      return [
        200,
        {
          value: letter.files.map((file) => ({
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: file.name,
            contentType: file.contentType,
            contentBytes: file.bytes.toString('base64'),
          })),
        },
      ];
    if (rest === '/attachments') {
      letter.files.push({
        name: body.name,
        contentType: body.contentType,
        bytes: Buffer.from(body.contentBytes, 'base64'),
      });
      return [201, {}];
    }
    if (rest === '/send') {
      if (!letter.isDraft) return [400, {}];
      letter.isDraft = false;
      sent.push(letter);
      return [202, null];
    }
    return [404, {}];
  }

  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const at = new URL(request.url!, url);
    const [status, result] = at.pathname.endsWith('/oauth2/v2.0/token')
      ? token(new URLSearchParams(raw))
      : request.headers.authorization?.startsWith('Bearer access-') && !revoked
        ? graph(request.method!, at, raw ? JSON.parse(raw) : {})
        : [401, {}];
    response
      .writeHead(status as number, { 'content-type': 'application/json' })
      .end(result === null ? '' : JSON.stringify(result));
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    sent,
    /** The person signs in on Microsoft's page, which sends them back with a code. */
    approve(page: string) {
      const asked = new URL(page).searchParams;
      const code = `code-${next++}`;
      codes.set(code, {
        challenge: asked.get('code_challenge')!,
        redirect: asked.get('redirect_uri')!,
        client: asked.get('client_id')!,
      });
      return { code, state: asked.get('state')! };
    },
    deliver(mailbox: string, fields: Partial<Letter>) {
      const letter = blank(mailbox, { isDraft: false, at: new Date(), to: [mailbox], ...fields });
      letters.push(letter);
      return letter;
    },
    /** An administrator takes the permission away. */
    revoke: () => void (revoked = true),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
