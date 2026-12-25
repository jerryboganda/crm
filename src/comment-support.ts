/** What Meta lets a business do with comments. The settings page and docs/PROVIDERS.md show this one list. */
export type CommentPlatform = 'facebook' | 'instagram';
export type Placement = 'post' | 'ad';
export const commentSteps = ['read', 'reply', 'private', 'hide', 'delete'] as const;
export type CommentStep = (typeof commentSteps)[number];

/** Each needs Meta's review before the service may use it for a business that does not own the app. */
export const permissionsFor: Record<CommentPlatform, Record<CommentStep, string[]>> = {
  facebook: {
    read: ['pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content'],
    reply: ['pages_manage_engagement'],
    private: ['pages_messaging'],
    hide: ['pages_manage_engagement'],
    delete: ['pages_manage_engagement'],
  },
  instagram: {
    read: ['instagram_basic', 'instagram_manage_comments', 'pages_read_engagement'],
    reply: ['instagram_manage_comments'],
    private: ['instagram_manage_messages'],
    hide: ['instagram_manage_comments'],
    delete: ['instagram_manage_comments'],
  },
};

/** Meta takes one private reply to a comment, and none after this many days. */
export const privateDays = 7;
/** An automatic answer that comes later than this would only surprise. */
export const answerHours = 24;

export type SupportNote = 'boostedIsPost' | 'darkPost' | 'deletionUnseen' | 'adKnown';
/** Meta offers the same steps in all four places. What differs is what it tells about them. */
export const commentSupport: { platform: CommentPlatform; placement: Placement; note: SupportNote }[] = [
  { platform: 'facebook', placement: 'post', note: 'boostedIsPost' },
  { platform: 'facebook', placement: 'ad', note: 'darkPost' },
  { platform: 'instagram', placement: 'post', note: 'deletionUnseen' },
  { platform: 'instagram', placement: 'ad', note: 'adKnown' },
];

/** Permissions that are known to be missing. When Meta did not say what was allowed, nothing is known. */
export const missingFor = (
  platform: CommentPlatform,
  step: CommentStep,
  granted: readonly string[] | null,
) => (granted ? permissionsFor[platform][step].filter((one) => !granted.includes(one)) : []);

/** Where a person answers by hand, on Meta's own pages. */
export const byHand = (
  platform: CommentPlatform,
  post: { url: string | null; external_id: string },
  comment?: string,
) => {
  if (platform === 'instagram') return post.url ?? 'https://business.facebook.com/latest/inbox';
  const url = new URL(post.url ?? `https://www.facebook.com/${encodeURIComponent(post.external_id)}`);
  if (comment) url.searchParams.set('comment_id', comment.split('_').at(-1)!);
  return url.href;
};
