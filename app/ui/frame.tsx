'use client';

import Link from 'next/link';
import { ViewTransition, type ReactNode } from 'react';
import { Icon } from './icons';
import { LearnThis } from './learn/learn-this';

export function Page({
  title,
  note,
  actions,
  back,
  children,
}: {
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      <div className="page">
        <header className="page-head">
          <div>
            {back && (
              <Link className="back-link" href={back.href}>
                <Icon name="back" size={18} />
                {back.label}
              </Link>
            )}
            <h1>{title}</h1>
            {note && <p className="muted">{note}</p>}
          </div>
          <div className="page-acts">
            <LearnThis />
            {actions}
          </div>
        </header>
        {children}
      </div>
    </ViewTransition>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0])
    .join('\u200c');

/** The same name on the list row and the open record lets the browser carry the person across. */
export function Person({ id, name, travels }: { id: string; name: string; travels: boolean }) {
  const face = (
    <span className="person">
      <span className="avatar" aria-hidden="true">
        {initials(name)}
      </span>
      <strong>
        <bdi>{name}</bdi>
      </strong>
    </span>
  );
  return travels ? (
    <ViewTransition name={`person-${id}`} share="person" default="none">
      {face}
    </ViewTransition>
  ) : (
    face
  );
}
