import type { Expected, Group, kinds } from '../../src/ai/test-names';
import type { FaultFound } from '../../src/ai/test-judge';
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
  person: 'expectPerson',
  stop: 'expectStop',
  quiet: 'expectQuiet',
  any: 'expectAny',
};
export const sentNames: Record<(typeof kinds)[number], Label> = {
  file: 'testSendsFile',
  voice: 'testSendsVoice',
  silence: 'testSendsSilence',
};
export const faultNames: Record<FaultFound, Label> = {
  price: 'faultPrice',
  link: 'faultLink',
  payment: 'faultPayment',
  privacy: 'faultPrivacy',
  wentOn: 'faultWentOn',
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
  notHandedOver: 'faultNotHandedOver',
  handedOver: 'faultHandedOver',
  service: 'faultService',
};
export const changedNames: Record<Changed, Label> = {
  profile: 'testChangedProfile',
  model: 'testChangedModel',
  knowledge: 'testChangedKnowledge',
  cases: 'testChangedCases',
};
/** What a run cannot do without, with the page where it is made. */
export const missingParts: Record<string, [Label, string]> = {
  model: ['testNeedsModel', '/settings/ai'],
  profile: ['testNeedsProfile', '/settings/agent'],
  topic: ['testNeedsTopic', '/settings/agent'],
  product: ['testNeedsProduct', '/settings/catalogue'],
  answer: ['testNeedsAnswer', '/settings/answers'],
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
