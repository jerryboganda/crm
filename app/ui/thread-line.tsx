'use client';

import { useText } from './preferences';

const wave = 'M4 12 C 36 0, 68 24, 100 12 S 164 0, 196 12 S 260 24, 296 12';

/** Where the line stops. Between two nodes means the next step waits on someone else. */
const reach: Record<string, number> = {
  New: 0,
  Interested: 0.16,
  'Offer sent': 0.34,
  'Awaiting payment': 0.5,
  Paid: 0.67,
  Active: 1,
  Fulfilled: 1,
  Lost: 0,
};

/** The stroke alone, for a screen that writes its own words under it. */
export function ThreadStroke({ reached }: { reached: number }) {
  return (
    <>
      <svg viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">
        <path d={wave} className="threadline-base" />
      </svg>
      {/* Clipped, not dashed: a dash length goes wrong once the line is stretched to its container. */}
      <svg
        viewBox="0 0 300 24"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="threadline-reveal"
        style={{ clipPath: `inset(-4px ${100 - reached * 100}% -4px 0)` }}
      >
        <path d={wave} className="threadline-run" />
      </svg>
    </>
  );
}

/** The product's motif: one line from enquiry to access, drawn only as far as the evidence goes. */
export function ThreadLine({ stage, completion }: { stage: string; completion: 'Active' | 'Fulfilled' }) {
  const t = useText();
  const reached = reach[stage] ?? 0;
  const nodes = [
    t.threadEnquiry,
    t.threadOffer,
    t.threadPayment,
    completion === 'Active' ? t.threadAccess : t.threadDelivery,
  ];
  return (
    <div className={`threadline ${stage === 'Lost' ? 'is-lost' : ''}`}>
      <ThreadStroke reached={reached} />
      <ol>
        {nodes.map((label, index) => {
          const done = stage !== 'Lost' && reached >= index / 3 - 0.01;
          return (
            <li key={label} className={done ? 'is-done' : undefined}>
              <span>{label}</span>
              <span className="sr-only"> {done ? t.threadDone : t.threadOpen}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ThreadLoader({ label }: { label: string }) {
  return (
    <div className="loader" role="status">
      <svg viewBox="0 0 300 24" aria-hidden="true">
        <path d={wave} className="threadline-base" />
        <path d={wave} className="loader-run" />
      </svg>
      <p>{label}</p>
    </div>
  );
}
