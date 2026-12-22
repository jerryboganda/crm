import type { Transaction } from './db.ts';

const examples = {
  education: {
    item: 'Sample study pack',
    amount: 10000,
    enquiry: 'Hi, could you tell me about the sample study pack?',
  },
  retail: { item: 'Sample everyday tote', amount: 2500, enquiry: 'Hi, is the sample tote available?' },
};

export async function seedExample(
  tx: Transaction,
  id: string,
  actor: string,
  currency: string,
  template: 'blank' | keyof typeof examples,
) {
  if (template === 'blank') return;
  const { item, amount, enquiry } = examples[template];
  const conversation = crypto.randomUUID();
  const contact = crypto.randomUUID();
  await tx.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Sam Example')", [id, contact]);
  await tx.query(
    "insert into contact_identities (workspace_id,id,contact_id,kind,value) values ($1,$2,$3,'phone','+12025550101')",
    [id, crypto.randomUUID(), contact],
  );
  await tx.query(
    `insert into conversations (workspace_id,id,contact_id,channel,assignee,created_at)
    values ($1,$2,$3,'Demo inbox',$4,now() - interval '20 minutes')`,
    [id, conversation, contact, actor],
  );
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
    values ($1,$2,$3,'incoming',$4,now() - interval '20 minutes')`,
    [id, crypto.randomUUID(), conversation, enquiry],
  );
  await tx.query(
    'insert into products (workspace_id,id,sku,name,amount,currency) values ($1,$2,$3,$4,$5,$6)',
    [id, crypto.randomUUID(), 'SAMPLE-001', item, amount, currency],
  );
}
