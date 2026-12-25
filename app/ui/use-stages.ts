'use client';

import { settledStages, stageLabels } from '../stages';
import { usePreferences, useText } from './preferences';
import { useWorkspace } from './session';

/** Later stages follow offers and payments, so a person can only place an opportunity in one of these kinds. */
const byHand = ['New', 'Interested', 'Lost'];

export type StageChoice = ReturnType<typeof useStages>['all'][number];

/** The stages of this business, in its own order and words. `kind` is what a stage means to the app. */
export function useStages() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const stages = snapshot.stages ?? [];
  const all = stages.map(({ id, kind, en, ar, nextEn, nextAr, hidden }) => ({
    id,
    kind,
    /** What to ask the server for. A kind stands for every stage of it, so it will do while there is one. */
    key: stages.some((other) => other.id !== id && other.kind === kind) ? id : kind,
    name: locale === 'ar' ? ar : en,
    next: locale === 'ar' ? (nextAr ?? nextEn) : (nextEn ?? nextAr),
    hidden,
  }));
  // Access is switched on or goods are delivered, and a business uses one of the two.
  const shown = all.filter(
    ({ kind, hidden }) =>
      !hidden && (!['Active', 'Fulfilled'].includes(kind) || kind === active.completion_stage),
  );
  return {
    all,
    shown,
    /** A stage somebody added a moment ago has no name on this screen yet, so its kind stands in. */
    nameOf: (id: string, kind: string) => all.find((stage) => stage.id === id)?.name ?? t[stageLabels[kind]],
    /** Where a person may move this opportunity by hand. */
    targets: (deal: { stage: string; stageId: string }) =>
      settledStages.includes(deal.stage)
        ? []
        : shown.filter(
            ({ id, kind }) => id !== deal.stageId && (byHand.includes(kind) || kind === deal.stage),
          ),
    /** What a filter offers, with the choices made earlier that it would no longer offer. */
    options(...chosen: (string | undefined)[]) {
      const offered = new Map<string, string>(shown.map(({ key, name }) => [key, name]));
      for (const value of chosen) {
        const meant = all.filter(({ id, kind }) => id === value || kind === value);
        if (value && !offered.has(value)) offered.set(value, meant.map(({ name }) => name).join(' · '));
      }
      return [...offered].map(([value, name]) => ({ value, name }));
    },
  };
}
