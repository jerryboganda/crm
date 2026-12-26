import type { en } from '../../app/language.ts';
import type { Gap } from './costs.ts';
import type { Age } from './facts.ts';
import type { Journey } from './filters.ts';
import type { LossRow } from './losses.ts';
import type { Measure } from './records.ts';
import type { WaitBand } from './replies.ts';
import type { Figure } from './results.ts';
import type { TargetOrderFigure } from './target-orders.ts';

type Label = keyof typeof en;

/** What screens and files call the things a report counts, so that both use the same words. */
export const journeyLabels: Record<Journey, Label> = {
  facebook: 'jFacebook',
  instagram: 'jInstagram',
  meta: 'jMeta',
  tiktok: 'jTiktok',
  google: 'jGoogle',
  campaign: 'jCampaign',
  organic: 'jOrganic',
  direct: 'jDirect',
  told: 'jTold',
  unknown: 'jUnknown',
};
/** Where customers say they heard of the business. */
export const toldSources: Record<string, Label> = {
  facebook: 'sourceFacebook',
  instagram: 'sourceInstagram',
  tiktok: 'sourceTiktok',
  google: 'sourceGoogle',
  friend: 'sourceFriend',
  website: 'sourceWebsite',
  other: 'sourceOther',
};
export const sourceLabels: Record<string, Label> = {
  ...toldSources,
  meta: 'sourceMeta',
  unknown: 'jUnknown',
};
export const ageLabels: Record<Age, Label> = {
  0: 'repAge0',
  3: 'repAge3',
  7: 'repAge7',
  14: 'repAge14',
  30: 'repAge30',
};
export const waitLabels: Record<WaitBand, Label> = {
  under5: 'repUnder5',
  under15: 'repUnder15',
  under60: 'repUnder60',
  over60: 'repOver60',
};
export const lossReasons: Record<string, Label> = {
  price: 'lossPrice',
  timing: 'lossTiming',
  no_reply: 'lossNoReply',
  not_eligible: 'lossNotEligible',
  alternative: 'lossAlternative',
  other: 'lossOther',
};
/** Why a sale was lost, or why an opportunity is left out of conversion. */
export const recordReasons: Record<string, Label> = {
  ...lossReasons,
  duplicate: 'aDuplicate',
  support: 'aSupportMatter',
};
/** The figures of the team report, of a person's results, of a saved day and of the targets. */
export const figureLabels: Record<Figure | TargetOrderFigure, Label> = {
  waits: 'resWaits',
  inTime: 'resInTime',
  late: 'resLate',
  unanswered: 'resUnanswered',
  deals: 'targetDeals',
  orders: 'repPaidOrders',
  refunds: 'targetRefunds',
  commission: 'commissionTitle',
  customers: 'resCustomers',
  sent: 'resSent',
  received: 'resReceived',
  firstReplies: 'resFirst',
  laterReplies: 'resLater',
  done: 'resDone',
  planned: 'resPlanned',
  overdue: 'resOverdue',
  cancelled: 'resCancelled',
};
/** Every item that a lost deal was about, or the one line for a deal that was about none. */
export const lostItems = ({ item, product, also }: LossRow) =>
  item === null ? [{ item: 'none', product: null }] : [{ item, product }, ...also];
/** The splits of the lost deals. */
export const lossSplits = {
  item: 'repByItem',
  campaign: 'repCampaign',
  source: 'repBySource',
  person: 'repByPerson',
  stage: 'repLostFrom',
} as const satisfies Record<string, Label>;
export const measureLabels: Record<Measure, Label> = {
  enquiries: 'newEnquiries',
  started: 'attStarted',
  replies: 'repAnswered',
  handovers: 'recHandovers',
  waiting: 'repWaiting',
  opportunities: 'repOpportunities',
  qualified: 'repQualified',
  qualifiedByAd: 'attQualified',
  excluded: 'repLeftOut',
  converted: 'recConverted',
  provisional: 'recProvisional',
  orders: 'repPaidOrders',
  renewals: 'renewals',
  topups: 'topUps',
  repeats: 'repRepeat',
  refunds: 'recRefunds',
  advertised: 'recAdvertised',
  payers: 'costPayers',
  late: 'attLate',
  organic: 'attOrganic',
  otherSource: 'attOther',
  unknownSource: 'jUnknown',
  matched: 'attMatched',
  paidByHand: 'attPaidByHand',
  followups: 'repFollowups',
  overdue: 'repOverdue',
  planned: 'repPlanned',
  unowned: 'repNoOwner',
  standing: 'repStalled',
  idle: 'recIdle',
  lost: 'repLostTotal',
  reopened: 'recReopened',
  recovered: 'recRecovered',
  sent: 'recSent',
  judged: 'recJudged',
  wrong: 'recWrong',
  asked: 'recAsked',
  answered: 'recAnswered',
  positive: 'recPositive',
  poor: 'repPoor',
};
/** These count what is open now, whatever period the report covers. */
export const countedNow: Measure[] = ['waiting', 'overdue', 'planned', 'unowned', 'standing', 'idle'];
/** Why nothing can be worked out from the cost of an advert. */
export const costGaps: Record<Gap, Label> = {
  noSpend: 'repNoSpend',
  incomplete: 'costIncomplete',
  zeroSpend: 'repZeroSpend',
  noRate: 'repNoCostRate',
};
