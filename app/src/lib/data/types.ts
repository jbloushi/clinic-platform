// Domain model — the single source of truth used by the UI.
// Both providers (Mock and Database) map their world into these types.

export type ISODate = string;      // "2026-07-05"
export type ISODateTime = string;  // "2026-07-05T09:30:00Z"

export type AppointmentStatus =
  | 'draft'
  | 'held'
  | 'pending_approval'
  | 'pending_payment'
  | 'confirmed'
  | 'checked_in'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export const APPOINTMENT_STATUS_LABEL: Record<AppointmentStatus, string> = {
  draft: 'Draft',
  held: 'Held',
  pending_approval: 'Waiting for approval',
  pending_payment: 'Pending payment',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No show',
};

export interface Patient {
  id: string;                       // provider id
  mrn?: string;              // legacy numeric pid, if known
  firstName: string;
  lastName: string;
  mobile: string;
  email?: string;
  dateOfBirth?: ISODate;
  sex?: 'male' | 'female' | 'other' | 'unknown';
  address?: string;
  nationality?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  insuranceNote?: string;
  createdAt?: ISODateTime;
}

/**
 * A clinic location. Appointments carry its numeric id, which makes it the
 * anchor for a Branch — the platform `Branch` row holds the bilingual name and
 * publishing state, and points here.
 */
export interface Facility {
  /** Numeric location id. */
  id: string;
  name: string;
  address?: string;
  phone?: string;
  active: boolean;
}

export interface Practitioner {
  id: string;                       // provider id
  /** Numeric location id this practitioner is assigned to, if any. */
  facilityId?: string;
  numericId?: string;        // numeric user id (needed for pc_aid in appointment writes)
  firstName: string;
  lastName: string;
  title: string;                    // "Dr."
  specialty: string;
  role?: string;                    // raw role (doctor / nurse / …); format for display via formatSpecialistRole
  bio?: string;
  photoUrl?: string;
  consultationFeeMinor: number;
  currency: string;
  active: boolean;
  availability: AvailabilityRule[];
}

export interface AvailabilityRule {
  dayOfWeek: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  startTime: string;                // "09:00"
  endTime: string;                  // "13:00"
  slotMinutes: number;
  /** Platform Branch id. Absent means the rule applies at every branch. */
  branchId?: string;
}

export interface Slot {
  practitionerId: string;
  start: ISODateTime;
  end: ISODateTime;
  available: boolean;
}

export interface Appointment {
  id: string;                       // appointment id
  patientId: string;                // patient id
  patientName?: string;
  practitionerId: string;
  practitionerName?: string;
  serviceId?: string;
  serviceName?: string;
  start: ISODateTime;
  end: ISODateTime;
  status: AppointmentStatus;
  reason?: string;
}

export interface Encounter {
  id: string;
  patientId: string;
  practitionerId: string;
  appointmentId?: string;
  date: ISODateTime;
  reason?: string;
  note?: string;
  /** Set once the clinician has signed; a signed note is not edited, only added to. */
  signedAt?: ISODateTime;
  addenda?: EncounterAddendum[];
}

export interface EncounterAddendum {
  id: string;
  text: string;
  authorName: string;
  createdAt: ISODateTime;
}

export interface MedicalHistory {
  problems: { id?: string; code?: string; label: string; onsetDate?: ISODate; active: boolean }[];
  allergies: { id?: string; substance: string; reaction?: string; severity?: string }[];
  /** A clinician confirmed there are no known allergies. Without it, an empty list means "not recorded". */
  allergiesConfirmedNone?: boolean;
  medications: { id?: string; name: string; dosage?: string; startDate?: ISODate; active: boolean }[];
  vitals: {
    date: ISODateTime;
    systolic?: number;
    diastolic?: number;
    pulse?: number;
    temperatureC?: number;
    heightCm?: number;
    weightKg?: number;
  }[];
  /** `downloadable` = a stored file exists (served from /api/documents/<id>). */
  documents: { id: string; title: string; category: string; date: ISODateTime; downloadable?: boolean }[];
}

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface PatientQuery { query?: string; limit?: number; offset?: number }
export interface PractitionerQuery { specialty?: string; activeOnly?: boolean; query?: string }
export interface AppointmentQuery {
  patientId?: string;
  practitionerId?: string;
  from?: ISODate;
  to?: ISODate;
  status?: AppointmentStatus[];
}
