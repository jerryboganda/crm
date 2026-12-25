import { createHmac } from 'node:crypto';
import type { fakeMeta, MetaPage } from './fake-meta';

export const digits = (length = 12) =>
  `${1 + Math.floor(Math.random() * 9)}${Array.from({ length: length - 1 }, () => Math.floor(Math.random() * 10)).join('')}`;

export const signedBy = (secret: string, body: string) => ({
  'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
});
const seconds = (at: number) => Math.floor(at / 1000);
export type Words = {
  post?: string;
  id?: string;
  under?: string;
  from?: string;
  name?: string;
  ago?: number;
  ad?: string;
  dark?: boolean;
  verb?: string;
};
const person = { id: '7770001112223', name: 'Mona Adel' };

type Place = { page: MetaPage };

/** Writes comments on Meta's side, and the deliveries that tell this app about them. */
export function commentNews(meta: () => Awaited<ReturnType<typeof fakeMeta>>) {
  /** Somebody writes a comment on Facebook, on Meta's side and in the delivery that tells us. */
  function onFacebook(at: Place, text: string, about: Words = {}) {
    const post = about.post ?? `${at.page.id}_${digits(10)}`;
    const id = about.id ?? `${post.split('_')[1]}_${digits(10)}`;
    const written = Date.now() - (about.ago ?? 0);
    const from = about.from ?? person.id;
    if ((about.verb ?? 'add') === 'add') meta().write(id, about.under ?? post, from, text, written);
    const body = JSON.stringify({
      object: 'page',
      entry: [
        {
          id: at.page.id,
          time: seconds(Date.now()),
          changes: [
            {
              field: 'feed',
              value: {
                ...{ item: 'comment', verb: about.verb ?? 'add', comment_id: id, post_id: post },
                ...{ parent_id: about.under ?? post, from: { id: from, name: about.name ?? person.name } },
                ...{ message: text, created_time: seconds(written) },
                post: {
                  is_published: !about.dark,
                  permalink_url: `https://www.facebook.com/${at.page.id}/posts/${post.split('_')[1]}`,
                },
              },
            },
          ],
        },
      ],
    });
    return { post, id, body };
  }
  function onInstagram(at: Place, text: string, about: Words = {}) {
    const post = about.post ?? digits(17);
    const id = about.id ?? digits(17);
    const from = about.from ?? person.id;
    meta().write(id, about.under ?? post, from, text);
    const body = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: at.page.instagram!.id,
          time: seconds(Date.now()),
          changes: [
            {
              field: 'comments',
              value: {
                ...{ id, text, from: { id: from, username: 'mona.rides' } },
                ...(about.under && { parent_id: about.under }),
                media: {
                  id: post,
                  media_product_type: about.ad ? 'AD' : 'FEED',
                  ...(about.ad && { ad_id: about.ad, ad_title: 'Spring' }),
                },
              },
            },
          ],
        },
      ],
    });
    return { post, id, body };
  }

  return { onFacebook, onInstagram };
}
