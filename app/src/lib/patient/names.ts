/**
 * A patient's name is set once and then kept. The sign-in form says
 * "First name (new patients)", but it used to overwrite the name on every
 * login, so typing someone else's name while booking (a parent for a child)
 * silently renamed the parent's own account. Names are only ever filled in
 * where they are missing.
 */

type Names = { firstName?: string | null; lastName?: string | null };

const clean = (value?: string | null) => value?.trim() || undefined;

/**
 * A patient may correct their own name only until it has been written to their
 * medical record. After that, changing it here would leave the account and the
 * record disagreeing (there is no way to update the record from this site), so
 * the clinic does it.
 */
export function canChangeName(identity: { openemrPatientUuid?: string | null }): boolean {
  return !identity.openemrPatientUuid;
}

/** Which parts of the name the account still lacks. */
export function missingNameParts(identity: Names | null): { first: boolean; last: boolean } {
  return { first: !clean(identity?.firstName), last: !clean(identity?.lastName) };
}

/** The name fields that may be written: only those the account doesn't have yet. */
export function namesToStore(existing: Names | null, given: Names): { firstName?: string; lastName?: string } {
  const missing = missingNameParts(existing);
  return {
    firstName: missing.first ? clean(given.firstName) : undefined,
    lastName: missing.last ? clean(given.lastName) : undefined,
  };
}
