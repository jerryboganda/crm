import type { GuideRule } from '../../src/quality';

/** The guide as people read it. */
export const Rules = ({ rules }: { rules: GuideRule[] }) => (
  <ol className="guide-rules">
    {rules.map(({ id, title, body }) => (
      <li key={id}>
        <strong>
          <bdi>{title}</bdi>
        </strong>
        <p>
          <bdi>{body}</bdi>
        </p>
      </li>
    ))}
  </ol>
);
