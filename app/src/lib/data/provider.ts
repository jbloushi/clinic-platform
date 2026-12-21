import type {
  Appointment,
  AppointmentQuery,
  AppointmentStatus,
  Encounter,
  Facility,
  ISODate,
  ISODateTime,
  MedicalHistory,
  Paged,
  Patient,
  PatientQuery,
  Practitioner,
  PractitionerQuery,
  Slot,
} from './types';

/** The details staff may edit after a patient is registered. */
export type PatientDetailsUpdate = Partial<
  Pick<Patient, 'firstName' | 'lastName' | 'mobile' | 'email' | 'dateOfBirth' | 'sex' | 'address' | 'nationality' | 'emergencyContactName' | 'emergencyContactPhone' | 'insuranceNote'>
>;

export interface DataProvider {
  // Patients
  getPatients(q?: PatientQuery): Promise<Paged<Patient>>;
  getPatientById(id: string): Promise<Patient | null>;
  createPatient(data: Omit<Patient, 'id' | 'createdAt'>): Promise<Patient>;
  /** Change a patient's details. Only the fields given are changed; an empty string clears an optional one. */
  updatePatient(id: string, data: PatientDetailsUpdate): Promise<Patient>;

  // Practitioners
  getPractitioners(q?: PractitionerQuery): Promise<Practitioner[]>;
  getPractitionerById(id: string): Promise<Practitioner | null>;
  createPractitioner(data: Omit<Practitioner, 'id'> & { npi?: string; email?: string }): Promise<Practitioner>;
  updatePractitioner(
    id: string,
    data: Partial<Pick<Practitioner, 'firstName' | 'lastName' | 'title' | 'specialty' | 'bio'>> & { npi?: string },
  ): Promise<Practitioner>;
  setPractitionerActive(id: string, active: boolean): Promise<void>;

  // Facilities (clinic locations; a platform Branch points at one of these)
  getFacilities(): Promise<Facility[]>;
  getFacilityById(id: string): Promise<Facility | null>;
  createFacility(data: { name: string; address?: string; phone?: string }): Promise<Facility>;

  // Scheduling
  getAvailableSlots(
    practitionerId: string,
    from: ISODate,
    to: ISODate,
    slotMinutes?: number,
    /**
     * Restricts availability to rules scoped to this branch (plus any rule with
     * no branch, which means "all branches"). Optional so the ~8 existing call
     * sites keep working unchanged.
     *
     * When given, slots outside the patient booking window for this branch
     * (and service, if known) come back `available: false` — see
     * lib/booking/policy.ts. Pass `ignorePolicy` for staff-only views.
     */
    opts?: { branchId?: string; serviceId?: string; ignorePolicy?: boolean },
  ): Promise<Slot[]>;
  getAppointments(q?: AppointmentQuery): Promise<Appointment[]>;
  getAppointmentById(id: string): Promise<Appointment | null>;
  createAppointment(data: {
    patientId: string;
    practitionerId: string;
    start: ISODateTime;
    end: ISODateTime;
    reason?: string;
    status?: AppointmentStatus;
    /** Numeric clinic location id. */
    facilityId?: string | number;
  }): Promise<Appointment>;
  updateAppointmentStatus(id: string, status: AppointmentStatus): Promise<Appointment>;

  // Clinical (reads)
  getEncounters(q: { patientId?: string; practitionerId?: string; id?: string }): Promise<Encounter[]>;
  getPatientMedicalHistory(patientId: string): Promise<MedicalHistory>;

  // Clinical (writes)
  /** Record a signed consultation (and its prescription, if any) in the patient's chart. */
  createEncounter(data: EncounterInput): Promise<{ id: string }>;
  /** Add a dated correction to a signed visit. Only providers that keep the chart themselves implement it. */
  addEncounterAddendum?(encounterId: string, data: { text: string; authorId: string; authorName: string }): Promise<{ id: string }>;
}

export type EncounterInput = {
  patientId: string;
  /** Signing clinician; falls back to the appointment's practitioner. */
  practitionerId?: string;
  appointmentId?: string;
  chiefComplaint: string;
  note: string;
  prescription?: { drug: string; dosage?: string };
  /** Further prescriptions from the same visit; providers that keep a medication list add them to it. */
  additionalPrescriptions?: { drug: string; dosage?: string }[];
  /** Who signed, for the record (staff id). */
  signedBy?: string;
}
