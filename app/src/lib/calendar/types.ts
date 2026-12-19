export type CalendarEventInput = {
  /** Stable id for this booking's entry: `booking-<id>@draljarallah.clinic`. */
  uid: string;
  bookingId: string;
  summary: string;
  description: string;
  location?: string;
  start: Date;
  end: Date;
};

export type ExistingEntry = { externalId: string; etag?: string | null };
export type BusyBlock = { start: Date; end: Date };

/** One external calendar, as the sync code sees it. Google and CalDAV each implement this. */
export interface CalendarDriver {
  /** Create the entry, or update it when `existing` is given. */
  upsertEvent(event: CalendarEventInput, existing?: ExistingEntry): Promise<ExistingEntry>;
  /** Remove the entry; already-gone is not an error. */
  deleteEvent(existing: ExistingEntry): Promise<void>;
  /** The doctor's busy times in [from, to), excluding the clinic's own entries. */
  listBusy(from: Date, to: Date): Promise<BusyBlock[]>;
}

/** Credentials/links the doctor has to fix themselves (revoked access, wrong password). */
export class CalendarAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CalendarAuthError';
  }
}

export const CLINIC_UID_SUFFIX = '@draljarallah.clinic';
export const clinicUid = (bookingId: string) => `booking-${bookingId}${CLINIC_UID_SUFFIX}`;
export const isClinicUid = (uid: string | null | undefined) => Boolean(uid && uid.startsWith('booking-') && uid.endsWith(CLINIC_UID_SUFFIX));
