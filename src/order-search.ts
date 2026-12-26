/**
 * What somebody typed or pasted to find an order: its number, the link to pay it, or the reference of its payment.
 * `ref` is what an order number may start with, and only when it is long enough to mean one order.
 */
export function orderSought(q = '') {
  const typed = (/\/pay\/(\w+)/.exec(q)?.[1] ?? q)
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .trim()
    .toLowerCase();
  return typed.startsWith('manual:') ? null : typed || null;
}

/** Whether an order that was offered in `chat` goes by what `sought` says. */
export const soldAs = (chat: string, sought: string) => `exists (select 1 from opportunities sp
  join quotes sq on (sq.workspace_id,sq.opportunity_id)=(sp.workspace_id,sp.id)
  join orders so on (so.workspace_id,so.quote_id)=(sq.workspace_id,sq.id)
  left join manual_payments sm on (sm.workspace_id,sm.ref)=(so.workspace_id,so.ref) and sm.state<>'rejected'
  where (sp.workspace_id,sp.conversation_id)=(${chat}.workspace_id,${chat}.id)
    and ((char_length(${sought})>=6 and starts_with(so.ref,${sought})) or lower(so.provider_ref)=${sought}
      or lower(sm.reference)=${sought}))`;
