const profiles = {
  S1: [
    'Critical',
    'Engineering and workspace administrators',
    'Complete tenant access and setup before admitting live data.',
  ],
  S2: [
    'High',
    'Engineering, operations and billing',
    'Complete operational controls and verify separate subscription and merchant flows.',
  ],
  0: [
    'Critical',
    'Engineering and provider administrators',
    'Establish the pinned runtime or approved sandbox and record the acceptance evidence.',
  ],
  1: [
    'High',
    'Engineering and channel operations',
    'Implement the remaining inbox behavior and verify it with the relevant workspace roles and channel.',
  ],
  2: [
    'High',
    'Engineering and merchant technical owners',
    'Exercise the authoritative merchant flow and verify the order ledger and attribution.',
  ],
  3: [
    'High',
    'Engineering and pilot owners',
    'Complete the remaining task or outreach controls and verify behavior against policy and delivery state.',
  ],
  4: [
    'Normal',
    'Engineering, data owner and bilingual QA',
    'Build the remaining review or grounding workflow and benchmark it against approved labeled data.',
  ],
  5: [
    'High',
    'Engineering, operations and independent QA',
    'Complete the report or release evidence and check the result against its source.',
  ],
  B: [
    'High',
    'Engineering and responsible provider owners',
    'Apply the source clause to the linked workstream and add case-level evidence before release.',
  ],
};

const external = {
  0.01: [
    'BLOCKED BY EXTERNAL DEPENDENCY',
    'Disposable Chatwoot CE runtime and platform token',
    'Run the pinned CE smoke harness on that runtime.',
  ],
  0.02: [
    'BLOCKED BY ACCESS OR PERMISSION',
    'Provider test credentials and channel ownership',
    'Verify the authorised test identities and record each permission and delivery result.',
  ],
  0.03: [
    'BLOCKED BY ACCESS OR PERMISSION',
    'Eligible Meta test number and WhatsApp Business Account authorisation',
    'Rehearse on the dedicated number and verify coexistence and revocation.',
  ],
  0.04: [
    'BLOCKED BY ACCESS OR PERMISSION',
    'Authorised WhatsApp history scope and opted-in test number',
    'Test permitted history separately and verify imported records never trigger an automation.',
  ],
  1.01: [
    'BLOCKED BY EXTERNAL DEPENDENCY',
    'Pinned Chatwoot runtime and approved channel',
    'Verify team replies in a real dedicated test inbox.',
  ],
  1.02: [
    'BLOCKED BY ACCESS OR PERMISSION',
    'Approved Instagram, Messenger, web chat, email and Telegram test assets',
    'Run and record one complete exchange on each channel.',
  ],
  'S2.06': [
    'BLOCKED BY ACCESS OR PERMISSION',
    'Owner-approved WhatsApp history and an eligible Meta test number',
    'Exercise refusal and authorised import with reconciliation.',
  ],
  'S2.10': [
    'BLOCKED BY USER DECISION',
    'Pilot, licensing, privacy and launch decisions',
    'Complete both pilots and obtain explicit commercial sign-off after technical readiness.',
  ],
  5.08: [
    'BLOCKED BY EXTERNAL DEPENDENCY',
    'Five eligible participants and private pilot sessions',
    'Run and record the five-person rehearsal and retests.',
  ],
  '5.10': [
    'BLOCKED BY USER DECISION',
    'Owner approval after independent QA and open acceptance',
    'Reconcile the ledger and obtain a separate version-specific release decision.',
  ],
};

function rowFor(row) {
  const [priority, owner, next] = profiles[row.id.split('.')[0]];
  const blocked = external[row.id];
  const status =
    row.verification === 'accepted'
      ? 'COMPLETED AND VERIFIED'
      : (blocked?.[0] ??
        (row.implementation === 'implemented'
          ? 'IMPLEMENTED BUT NOT VERIFIED'
          : 'PENDING AUTONOMOUS EXECUTION'));
  return {
    id: row.id,
    title: row.title,
    sourceLine: row.sourceLine,
    priority,
    component: row.component,
    description: row.originalText,
    status,
    implementation: row.implementation,
    verification: row.verification,
    files: row.evidence,
    evidence: row.tests,
    dependencies: [...row.dependencies, ...(blocked ? [blocked[1]] : [])],
    responsible: row.owner ?? owner,
    blocker: blocked?.[1] ?? row.blockers.join(' '),
    next:
      status === 'COMPLETED AND VERIFIED'
        ? 'Monitor the verified behavior in the release checklist.'
        : (blocked?.[2] ?? row.blockers[0] ?? next),
    subcases: row.children.map(({ id }) => id),
  };
}

export function executionFiles(entries, acceptanceCount) {
  const tasks = entries.map(rowFor);
  const counts = Object.create(null);
  for (const { status } of tasks.slice(0, acceptanceCount)) counts[status] = (counts[status] ?? 0) + 1;
  const cell = (value) => String(value).replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
  return {
    'EXECUTION_REGISTER.json': JSON.stringify({ acceptanceCount, counts, tasks }, null, 2) + '\n',
    'EXECUTION_REGISTER.md':
      '# Master execution register\n\nGenerated with the requirements manifest. Counts use the 80 acceptance cases. Cross-cutting obligations and linked subcases are tracked separately. Fixture evidence describes a verified local slice. Final acceptance remains a separate milestone.\n\n' +
      Object.entries(counts)
        .map(([status, count]) => `- ${status} · ${count}\n`)
        .join('') +
      '\n| ID and source | Priority | Execution status | Implementation and verification | Responsible | Evidence | Dependency or next action |\n| --- | --- | --- | --- | --- | --- | --- |\n' +
      tasks
        .map(
          (task) =>
            `| [${task.id}](BRIEF.md#L${task.sourceLine}) ${cell(task.title)} | ${task.priority} | ${task.status} | ${task.implementation} / ${task.verification} | ${task.responsible} | ${cell(task.evidence.join(', ') || 'Pending')} | ${cell(
              [task.blocker, task.next]
                .filter(Boolean)
                .filter((v, i, a) => a.indexOf(v) === i)
                .join(' '),
            )} |\n`,
        )
        .join('') +
      '\nExact linked clauses and completion evidence are in the [acceptance manifest](requirements.json). Active work, resume commands and environment blockers are in [project status](STATUS.md).\n',
  };
}
