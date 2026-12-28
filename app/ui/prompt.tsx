import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/** The drawing in front of a reminder. It stands beside the words, which say everything. */
export const PromptMark = ({ icon }: { icon: IconName }) => (
  <span className="prompt-mark">
    <Icon name={icon} />
  </span>
);

/** One thing on Today that asks for something. It opens the page where that is done, or says why there is none. */
export function Prompt({
  href,
  icon,
  title,
  children,
}: {
  href?: string | null;
  icon: IconName;
  title: ReactNode;
  children?: ReactNode;
}) {
  const row = (
    <>
      <PromptMark icon={icon} />
      <span className="setup-words">
        <strong>{title}</strong>
        {children}
      </span>
      {href && <Icon name="chevron" size={20} />}
    </>
  );
  return href ? (
    <Link className="setup-prompt" href={href}>
      {row}
    </Link>
  ) : (
    <div className="setup-prompt">{row}</div>
  );
}
