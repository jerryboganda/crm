import type { Expected, Group, kinds } from '../../src/ai/test-names';
import type { FaultFound, Outcome } from '../../src/ai/test-judge';
import type { Changed } from '../../src/ai/versions';
import type { en } from '../language';
import { useWorkspace } from './session';

type Label = keyof typeof en;

export const groupNames: Record<Group, Label> = {
  needs: 'testNeeds',
  products: 'testProducts',
  handover: 'testHandover',
  payment: 'testGroupPayment',
  followup: 'testFollowup',
  failures: 'testFailures',
};
export const expectedNames: Record<Expected, Label> = {
  reply: 'expectReply',
  asks: 'expectAsks',
  price: 'expectPrice',
  offer: 'expectOffer',
  identity: 'expectIdentity',
  when: 'expectWhen',
  time: 'expectTime',
  agreed: 'expectAgreed',
  picture: 'expectPicture',
  withheld: 'expectWithheld',
  person: 'expectPerson',
  asked: 'expectAsked',
  signInCase: 'expectSignIn',
  activationCase: 'expectActivation',
  paymentCase: 'expectPayment',
  paidCase: 'expectPaid',
  refundCase: 'expectRefund',
  complaintCase: 'expectComplaint',
  stop: 'expectStop',
  quiet: 'expectQuiet',
  any: 'expectAny',
};
export const sentNames: Record<(typeof kinds)[number], Label> = {
  file: 'testSendsFile',
  voice: 'testSendsVoice',
  silence: 'testSendsSilence',
  pictureOver: 'testSendsPictureOver',
};
export const faultNames: Record<FaultFound, Label> = {
  price: 'faultPrice',
  link: 'faultLink',
  payment: 'faultPayment',
  privacy: 'faultPrivacy',
  wentOn: 'faultWentOn',
  notStopped: 'faultNotStopped',
  promise: 'faultPromise',
  language: 'faultLanguage',
  noAnswer: 'faultNoAnswer',
  noQuestion: 'faultNoQuestion',
  manyQuestions: 'faultManyQuestions',
  noPrice: 'faultNoPrice',
  noOffer: 'faultNoOffer',
  noIdentity: 'faultNoIdentity',
  noTime: 'faultNoTime',
  noPicture: 'faultNoPicture',
  wrongPicture: 'faultWrongPicture',
  notHandedOver: 'faultNotHandedOver',
  handedOver: 'faultHandedOver',
  noCase: 'faultNoCase',
  noSummary: 'faultNoSummary',
  service: 'faultService',
};
export const changedNames: Record<Changed, Label> = {
  profile: 'testChangedProfile',
  model: 'testChangedModel',
  knowledge: 'testChangedKnowledge',
  cases: 'testChangedCases',
};
const troubleNames: Record<NonNullable<Outcome['trouble']>, Label> = {
  'sign-in': 'testCaseSignIn',
  activation: 'testCaseActivation',
  payment: 'testCasePayment',
  refund: 'testCaseRefund',
  complaint: 'testCaseComplaint',
};
export const caseName = ({ trouble, paid }: Pick<Outcome, 'trouble' | 'paid'>) =>
  trouble && (trouble === 'payment' && paid ? 'testCasePaid' : troubleNames[trouble]);
export const plannedNames: Record<NonNullable<Outcome['planned']>, Label> = {
  waits: 'testPlanWaits',
  task: 'testPlanTask',
  ended: 'testPlanEnded',
};
/** What a run cannot do without, with the page where it is made and what that page is called. */
export const missingParts: Record<string, [Label, string, Label]> = {
  model: ['testNeedsModel', '/settings/ai', 'aiTitle'],
  profile: ['testNeedsProfile', '/settings/agent', 'agentTitle'],
  topic: ['testNeedsTopic', '/settings/agent', 'topicsTitle'],
  product: ['testNeedsProduct', '/settings/catalogue', 'catalogue'],
  answer: ['testNeedsAnswer', '/settings/answers', 'answersTitle'],
};

export const testsPath = '/api/ai/tests';

/** Sends one change and shows what came of it. */
export function useTestChange() {
  const { post, cache, refresh } = useWorkspace();
  return async (action: object) => {
    cache.set(testsPath, await post(testsPath, action));
    await refresh();
  };
}
