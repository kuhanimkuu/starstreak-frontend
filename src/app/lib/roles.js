export const ROLE_LABELS = { owner: "Owner", admin: "Admin", moderator: "Moderator", host: "Host", cohost: "Co-host" };

/**
 * An author's role in a community or Flash, read from the space's own staff
 * lists (never from the post): owner/admin/moderator, or host/cohost/moderator.
 */
export function roleIn(space, userId, flash = false) {
  if (!space || !userId) return null;
  if (space.creator_id === userId) return flash ? "host" : "owner";
  if ((space.admins || []).includes(userId)) return flash ? "cohost" : "admin";
  if ((space.moderators || []).includes(userId)) return "moderator";
  return null;
}
