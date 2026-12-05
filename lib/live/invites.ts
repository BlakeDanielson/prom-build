/** Shared by the invitation email and the copyable message, so both say the same thing. */
export function invitationText(job: {
  organization: string;
  inviter: string;
  email: string;
  expiresAt: string;
  origin: string;
}) {
  const plain = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  const expires = new Date(job.expiresAt).toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  const organization = plain(job.organization);
  return {
    subject: `You're invited to help organize ${organization} on Schoolstub`,
    text: `${plain(job.inviter)} invited you to help organize ${organization} on Schoolstub.\n\nTo accept, open ${job.origin}/organizer and sign in, or create an account, using this email address: ${job.email}. Then choose Join.\n\nThe invitation expires on ${expires}. If you were not expecting it, you can ignore this email.`,
  };
}

export type TeamChange = { action: string; subject: string | null; actor: string | null };
/** One plain sentence per organization history entry. */
export function describeChange({ action, subject, actor }: TeamChange) {
  const who = subject ?? 'Someone',
    by = actor ?? 'Someone';
  switch (action) {
    case 'create':
      return `${by} created the organization`;
    case 'invite':
      return `${by} invited ${who}`;
    case 'cancel_invite':
      return `${by} cancelled the invitation for ${who}`;
    case 'join':
      return `${who} joined`;
    case 'decline':
      return `${who} declined an invitation`;
    case 'remove':
      return `${by} removed ${who}`;
    case 'leave':
      return `${who} left`;
    case 'grant_manager':
      return `${by} made ${who} a manager`;
    case 'revoke_manager':
      return `${by} removed ${who} as a manager`;
    default:
      return `${by} changed the team`;
  }
}
