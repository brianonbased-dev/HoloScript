/**
 * What Studio says about deleting a link. The wording is the house's (2026-12-22), kept word
 * for word. [N] is how many days the share database's backups are kept. It is unknown until
 * that database exists, so it stays blank here: the server fills it from its own setting, and
 * sharing does not switch on without one (lib/shareStore.ts).
 */
export const DELETE_ASK = 'Delete this link? It stops working now. Backup copies fade out within [N] days.';

export const DELETING_NOTE =
  "Deleting a link. Press delete twice and the link stops working right away — anyone who opens it sees 'Scene not found,' and it leaves your list and the live store. Studio's backups still hold the old link record for up to [N] days (backups exist so a broken database can be repaired). A backup never makes a deleted link work again on its own; the record is gone for good when the last backup containing it ages out.";

/** The wording with its number filled in, or '' when the server gave no number: a blank is never shown. */
export function withDays(text: string, days: unknown): string {
  return typeof days === 'number' && Number.isInteger(days) && days > 0 ? text.replace('[N]', String(days)) : '';
}
