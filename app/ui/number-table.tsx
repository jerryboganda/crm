'use client';

import { type ComponentProps, useEffect, useRef } from 'react';

const roles = {
  table: 'table',
  thead: 'rowgroup',
  tbody: 'rowgroup',
  tfoot: 'rowgroup',
  tr: 'row',
  td: 'cell',
};

/**
 * Holds one table. A computer shows it as it is and scrolls it when it is wider than its place. On a phone each row
 * becomes a block whose numbers stand next to the name of their column, so nobody has to scroll sideways.
 */
export function NumberTable(props: ComponentProps<'div'>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const table = box.current?.querySelector('table');
    if (!table) return;
    const heads = [...(table.tHead?.rows ?? [])].at(-1)?.cells ?? [];
    const names = [...heads].flatMap((head) =>
      Array<string>(head.colSpan).fill(head.textContent?.trim() ?? ''),
    );
    for (const row of [...table.tBodies, table.tFoot].flatMap((part) => [...(part?.rows ?? [])])) {
      let column = 0;
      for (const cell of row.cells) {
        cell.dataset.label = names[column] ?? '';
        column += cell.colSpan;
      }
    }
    // A browser may forget what a table is once its rows are laid out as blocks.
    table.role = roles.table;
    for (const [tag, role] of Object.entries(roles).slice(1))
      for (const element of table.querySelectorAll(tag)) element.role = role;
    for (const head of table.querySelectorAll('th'))
      head.role = head.scope === 'row' ? 'rowheader' : 'columnheader';
  });
  return <div tabIndex={0} {...props} className="scroll-x" ref={box} />;
}
