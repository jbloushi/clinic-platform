import { describe, expect, it } from 'vitest';
import { canChangeName, missingNameParts, namesToStore } from './names';

describe('namesToStore', () => {
  it('stores both names for a new account', () => {
    expect(namesToStore(null, { firstName: ' Sara ', lastName: 'Ahmad' })).toEqual({ firstName: 'Sara', lastName: 'Ahmad' });
  });
  it('never overwrites a name the account already has', () => {
    // A parent typing their child's name at login must not rename their own account.
    expect(namesToStore({ firstName: 'Mona', lastName: 'Ali' }, { firstName: 'Yousef', lastName: 'Ali' })).toEqual({
      firstName: undefined,
      lastName: undefined,
    });
  });
  it('fills only the part that is missing', () => {
    expect(namesToStore({ firstName: 'Mona', lastName: null }, { firstName: 'Yousef', lastName: 'Ali' })).toEqual({
      firstName: undefined,
      lastName: 'Ali',
    });
  });
  it('ignores blank input', () => {
    expect(namesToStore({ firstName: null, lastName: null }, { firstName: '  ', lastName: '' })).toEqual({
      firstName: undefined,
      lastName: undefined,
    });
  });
});

describe('canChangeName', () => {
  it('lets a patient fix a typo until the name is in their medical record', () => {
    expect(canChangeName({ openemrPatientUuid: null })).toBe(true);
    expect(canChangeName({})).toBe(true);
    expect(canChangeName({ openemrPatientUuid: 'abc' })).toBe(false);
  });
});

describe('missingNameParts', () => {
  it('reports what the account lacks', () => {
    expect(missingNameParts(null)).toEqual({ first: true, last: true });
    expect(missingNameParts({ firstName: 'Mona', lastName: ' ' })).toEqual({ first: false, last: true });
    expect(missingNameParts({ firstName: 'Mona', lastName: 'Ali' })).toEqual({ first: false, last: false });
  });
});
