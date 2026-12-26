import type { en } from '../app/language.ts';

type Text = keyof typeof en;

/** What a person can switch off for their phones, in the order the screen shows it. */
export const noticeGroups = {
  messages: 'pushMessages',
  chats: 'pushChats',
  replies: 'pushReplies',
  due: 'pushDue',
  mentions: 'pushMentions',
  sales: 'pushSales',
  trouble: 'pushTrouble',
} as const satisfies Record<string, Text>;
export type NoticeGroup = keyof typeof noticeGroups;

/**
 * `named` is used when the person who caused it is known, and holds a gap for `by`. `page` is where its work is done, when
 * that is not the chat.
 */
type Kind = { words: Text; named?: Text; group: NoticeGroup; page?: string };
/**
 * Every kind of notice. Lists, the note at the top of the screen and phones all read this, so a new kind is one line
 * here and its words in `app/language.ts`.
 */
export const noticeKinds = {
  message: { words: 'noticeMessage', group: 'messages' },
  assigned: { words: 'noticeAssigned', named: 'noticeAssignedBy', group: 'chats' },
  handover: { words: 'noticeHandover', group: 'chats' },
  unassigned: { words: 'noticeUnassigned', group: 'chats' },
  'reply-due': { words: 'noticeReplyDue', group: 'replies' },
  'reply-overdue': { words: 'noticeReplyOverdue', group: 'replies' },
  task: { words: 'noticeTask', group: 'due' },
  followup: { words: 'noticeFollowup', group: 'due' },
  mention: { words: 'noticeMentionPlain', named: 'noticeMention', group: 'mentions' },
  correction: { words: 'noticeCorrection', group: 'mentions' },
  'correction-answer': {
    words: 'noticeCorrectionAnswer',
    named: 'noticeCorrectionAnswerBy',
    group: 'mentions',
    page: '/review',
  },
  paid: { words: 'noticePaid', group: 'sales' },
  access: { words: 'noticeAccess', group: 'sales' },
  claim: { words: 'noticeClaim', group: 'sales', page: '/sales/review' },
  'owner-asked': { words: 'noticeOwnerAsked', group: 'sales', page: '/sales/owners' },
  'owner-decided': { words: 'noticeOwnerDecided', group: 'sales' },
  case: { words: 'noticeCase', group: 'chats', page: '/cases' },
  rating: { words: 'noticeRating', group: 'sales' },
  failed: { words: 'noticeFailed', group: 'trouble' },
} as const satisfies Record<string, Kind>;
export type NoticeKind = keyof typeof noticeKinds;

/** A kind written by a newer version than this one still says something. */
export const noticeKind = (kind: string): Kind =>
  (noticeKinds as Record<string, Kind>)[kind] ?? { words: 'noticeOther', group: 'messages' };
