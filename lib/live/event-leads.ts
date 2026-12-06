export type LeadChange = {
  action: string;
  reason: string;
  subject: string | null;
  actor: string | null;
};
/** One plain sentence per event lead history entry. */
export function describeLeadChange({ action, reason, subject, actor }: LeadChange) {
  const who = subject ?? 'Someone',
    by = actor ?? 'Someone';
  if (action === 'assign') return `${by} made ${who} an event lead`;
  if (action !== 'unassign') return `${by} changed the event leads`;
  if (reason !== 'membership_ended') return `${by} removed ${who} as an event lead`;
  if (!actor) return `${who} stopped being an event lead when their organizer access ended`;
  if (actor === subject)
    return `${who} stopped being an event lead when they left the organization`;
  return `${who} stopped being an event lead when ${by} removed them from the organization`;
}
