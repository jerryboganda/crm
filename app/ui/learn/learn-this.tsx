'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { chapters, lessonsAt } from '../../../src/learning/catalogue';
import { Fold } from '../fold';
import { Icon } from '../icons';
import { useText } from '../preferences';
import { useHost, useMayLearn } from './host';
import { titleOf, useLearning } from './progress';

/** The way from a page to its lessons. Nothing is drawn where there are none. */
export const LearnThis = () => useMayLearn() && <Lessons />;

function Lessons() {
  const t = useText();
  const path = usePathname();
  const { base } = useHost();
  const { all, finished } = useLearning();
  const here = path === base || path.startsWith(`${base}/`) ? [] : lessonsAt(path, all);
  if (!here.length) return null;
  if (here.length === 1)
    return (
      <Link className="button quiet learn-this" href={`${base}/${here[0].id}`} title={t.learnThis}>
        <Icon name="learn" size={20} />
        <span>{t.learnThis}</span>
      </Link>
    );
  const parts = chapters
    .map((chapter) => ({ chapter, own: here.filter((one) => one.chapter === chapter) }))
    .filter(({ own }) => own.length);
  return (
    <Fold
      panel="menu"
      icon="learn"
      className="learn-this"
      label={<span title={t.learnThis}>{t.learnThis}</span>}
    >
      <div className="learn-menu">
        {parts.map(({ chapter, own }) => (
          <section key={chapter} aria-label={t[`learnChapter_${chapter}`]}>
            {parts.length > 1 && <p className="small muted">{t[`learnChapter_${chapter}`]}</p>}
            <ul>
              {own.map((lesson) => (
                <li key={lesson.id}>
                  <Link href={`${base}/${lesson.id}`}>
                    <span>{t[titleOf(lesson.id)]}</span>
                    {finished(lesson) && (
                      <>
                        <Icon name="check" size={18} />
                        <span className="sr-only">{t.learnFinished}</span>
                      </>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Fold>
  );
}
