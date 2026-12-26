/** Why the agent gave a chat to a person. Each has its words in both languages in `app/ui/agent-chat.tsx`. */
export const handoverReasons = [
  /** The customer asked for a person. */
  'asked',
  /** Something is wrong: access, a refund or a complaint. */
  'trouble',
  /** The customer says they paid, which only a person can check. */
  'payment',
  /** The page shows another total than the agent gave. */
  'total',
  /** The customer wants to buy something that does not suit what they told. */
  'unsuited',
  /** Another team answers this topic. */
  'topic',
  /** Nobody approved the topic for the agent. */
  'notApproved',
  /** It did not understand twice. */
  'unclear',
  'file',
  'voice',
  'caseOpen',
  'optedOut',
  'tooMany',
  /** The AI service failed, is held, or its budget is spent. */
  'service',
  'tooLate',
  'notSent',
  'late',
  'off',
  // Why a suggestion needs a person as well.
  'price',
  'policy',
  'decision',
  'draftRefused',
  'chooseAccount',
  'pricesUnavailable',
  'conflict',
  'expired',
  'noPicture',
  'noLink',
] as const;
export type HandoverReason = (typeof handoverReasons)[number];
