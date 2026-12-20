import { z } from 'zod';

const envSchema = z.object({
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  USE_MOCK_DATA: z.enum(['true', 'false']).default('false'),
  /**
   * Where patients, doctors, appointments and clinical records live:
   *   database — the platform's own MariaDB (no OpenEMR needed)
   *   openemr  — an OpenEMR install, over its REST/FHIR APIs
   *   mock     — in-memory demo data (resets on restart)
   * Unset: falls back to USE_MOCK_DATA (true → mock, otherwise openemr).
   */
  DATA_PROVIDER: z.enum(['database', 'openemr', 'mock']).optional(),
  /** Where uploaded chart documents are kept (database mode). Use an absolute path outside the web root and back it up. */
  DOCUMENT_STORAGE_DIR: z.string().default('./storage/documents'),
  ALLOW_WRITES: z.enum(['true', 'false']).default('true'),

  ADAPTER_DATABASE_URL: z.string().default('file:./prisma/dev.db'),
  AUTH_SESSION_SECRET: z.string().min(32).default('dev-only-secret-change-me-please-32chars'),
  OTP_MODE: z.enum(['mock', 'sms', 'whatsapp']).default('mock'),
  PAYMENTS_PROVIDER: z.enum(['mock', 'stripe', 'tap', 'hyperpay']).default('mock'),

  /** Shared secret for the scheduled-job routes under /api/cron/*. */
  CRON_SECRET: z.string().default(''),

  /**
   * Restrict doctors and slots to the branch the patient chose.
   *
   * Off by default: it only produces correct results once every practitioner is
   * assigned to a branch in /ops/branches and per-branch availability is set.
   * Enabled prematurely it empties doctor lists, so the switch stays separate
   * from the code that writes the branch onto a booking (which is always safe).
   */
  BRANCH_FILTERING_ENABLED: z.enum(['true', 'false']).default('false'),

  /** Whether the auto-assignment pool is used at all; off falls back to patient choice only. */
  AUTO_ASSIGNMENT_ENABLED: z.enum(['true', 'false']).default('true'),
  /** Whether /book/v2 gates finalization on payment. Off skips straight to EMR creation. */
  PAYMENT_FINALIZATION_ENABLED: z.enum(['true', 'false']).default('true'),

  // WhatsApp Cloud API — the actual delivery channel for OTPs, booking
  // confirmations and reminders. Chatwoot is not a gateway; it only receives a
  // private note afterwards so agents can see the history. See lib/whatsapp.ts.
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
  WHATSAPP_ACCESS_TOKEN: z.string().default(''),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  WHATSAPP_OTP_TEMPLATE_NAME: z.string().default(''),
  WHATSAPP_BOOKING_TEMPLATE_NAME: z.string().default(''),
  WHATSAPP_REMINDER_TEMPLATE_NAME: z.string().default(''),
  WHATSAPP_TEMPLATE_LANG: z.string().default('en'),

  /**
   * How patient messages leave the system (see lib/messaging):
   *  - mock     — nothing is sent; every message is recorded in /ops/messages.
   *  - chatwoot — posted into the patient's Chatwoot conversation on
   *               CHATWOOT_WHATSAPP_INBOX_ID; the inbox's channel delivers it
   *               (Evolution API for the prototype, WhatsApp Cloud in production).
   *  - meta     — straight to the WhatsApp Cloud API (templates only).
   */
  MESSAGING_TRANSPORT: z.enum(['mock', 'chatwoot', 'meta']).default('mock'),
  /** Public base URL used in links sent to patients (payment links). */
  APP_PUBLIC_URL: z.string().default('http://localhost:3000'),

  // Chatwoot — the single gateway for WhatsApp (MESSAGING_TRANSPORT=chatwoot),
  // agent handover to department teams, and the WhatsApp booking bot.
  CHATWOOT_BASE_URL: z.string().default(''),
  CHATWOOT_ACCOUNT_ID: z.string().default(''),
  CHATWOOT_API_TOKEN: z.string().default(''),
  CHATWOOT_WHATSAPP_INBOX_ID: z.string().default(''),
  /**
   * `text` — plain messages; right for Evolution API (no template rules).
   * `template` — approved WhatsApp templates via `template_params`; required
   * for the WhatsApp Cloud inbox outside the 24-hour window. Switching from
   * the prototype to production is this setting plus the inbox id.
   */
  CHATWOOT_MESSAGE_MODE: z.enum(['text', 'template']).default('text'),
  /** Template language code as registered with Meta, e.g. `ar` or `en_US`. */
  CHATWOOT_TEMPLATE_LANG: z.string().default('ar'),
  CHATWOOT_TEMPLATE_OTP: z.string().default(''),
  CHATWOOT_TEMPLATE_BOOKING_CONFIRMED: z.string().default(''),
  CHATWOOT_TEMPLATE_APPOINTMENT_REMINDER: z.string().default(''),
  CHATWOOT_TEMPLATE_PAYMENT_LINK: z.string().default(''),
  CHATWOOT_TEMPLATE_PAYMENT_REMINDER: z.string().default(''),
  CHATWOOT_TEMPLATE_BOOKING_EXPIRED: z.string().default(''),
  CHATWOOT_TEMPLATE_BOOKING_CANCELLED: z.string().default(''),
  /**
   * WhatsApp booking assistant. The language model only *reads* messages
   * (intent, dates, doctor); the server validates availability and books. With
   * no LLM configured the assistant still works on its built-in Arabic/English
   * rules, just with less tolerance for unusual phrasing.
   */
  ASSISTANT_ENABLED: z.enum(['true', 'false']).default('true'),
  /**
   * Empty = the assistant answers every WhatsApp conversation. Set it (e.g. "/clinic") and the
   * assistant stays silent in a conversation until someone sends that phrase, which suits a
   * personal number or a demo. It then keeps answering until ASSISTANT_STOP_PHRASE, or until
   * ASSISTANT_ACTIVE_MINUTES pass without a message.
   */
  ASSISTANT_ACTIVATION_PHRASE: z.string().default(''),
  ASSISTANT_STOP_PHRASE: z.string().default('/stop'),
  ASSISTANT_ACTIVE_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  LLM_BASE_URL: z.string().default(''),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default(''),
  /** Shared secret Chatwoot's webhook must present (?token= or signature). */
  CHATWOOT_BOT_WEBHOOK_SECRET: z.string().default(''),
  /**
   * Doctor calendar sync. Google needs an OAuth client (Google Cloud Console →
   * Credentials → Web application, redirect URI
   * `<APP_PUBLIC_URL>/api/calendar/google/callback`); Apple/CalDAV needs
   * nothing here. Stored credentials are encrypted with the 32-byte hex key.
   * The three URL overrides exist for tests against a stand-in server.
   */
  GOOGLE_OAUTH_CLIENT_ID: z.string().default(''),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().default(''),
  CALENDAR_TOKEN_ENCRYPTION_KEY: z.string().default(''),
  /** Allow CalDAV servers on private/loopback addresses (local testing only). */
  CALDAV_ALLOW_PRIVATE_HOSTS: z.enum(['true', 'false']).default('false'),
  GOOGLE_AUTH_URL: z.string().default('https://accounts.google.com/o/oauth2/v2/auth'),
  GOOGLE_TOKEN_URL: z.string().default('https://oauth2.googleapis.com/token'),
  GOOGLE_CALENDAR_API: z.string().default('https://www.googleapis.com/calendar/v3'),
  /** Team that receives handovers when no department team applies (general reception). */
  CHATWOOT_DEFAULT_TEAM_ID: z.string().default(''),
  /** Legacy names, still honoured as fallbacks. */
  CHATWOOT_OTP_TEMPLATE_NAME: z.string().default(''),
  CHATWOOT_OTP_TEMPLATE_LANG: z.string().default(''),

  OPENEMR_BASE_URL: z.string().url().default('http://localhost/openemr'),
  OPENEMR_API_URL: z.string().url().default('http://localhost/openemr/apis/default/api'),
  OPENEMR_FHIR_URL: z.string().url().default('http://localhost/openemr/apis/default/fhir'),
  OPENEMR_OAUTH_TOKEN_URL: z.string().url().default('http://localhost/openemr/oauth2/default/token'),

  // Appointments carry OpenEMR's numeric facility and category ids. They differ
  // per install, so they're configuration rather than the constants they were.
  OPENEMR_FACILITY_ID: z.coerce.number().int().default(3),
  OPENEMR_APPOINTMENT_CATEGORY_ID: z.coerce.number().int().default(5),

  OPENEMR_GRANT_TYPE: z.enum(['password', 'client_credentials']).default('password'),
  OPENEMR_CLIENT_ID: z.string().default(''),
  OPENEMR_CLIENT_SECRET: z.string().default(''),
  OPENEMR_API_USERNAME: z.string().default(''),
  OPENEMR_API_PASSWORD: z.string().default(''),
  OPENEMR_SCOPES: z
    .string()
    .default(
      'openid api:oemr user/patient.cruds user/appointment.cruds user/practitioner.rs user/facility.rs user/encounter.rs api:fhir user/Patient.rs user/Practitioner.rs user/Appointment.rs user/Encounter.rs user/Condition.rs user/AllergyIntolerance.rs user/MedicationRequest.rs user/Observation.rs user/DocumentReference.rs'
    ),
});

export const env = envSchema.parse(process.env);
export const dataProviderKind: 'database' | 'openemr' | 'mock' =
  env.DATA_PROVIDER ?? (env.USE_MOCK_DATA === 'true' ? 'mock' : 'openemr');
/** True only for the in-memory demo provider. */
export const useMock = dataProviderKind === 'mock';
/** True when an OpenEMR install is the system of record (needs its URL/credentials). */
export const usesOpenEmr = dataProviderKind === 'openemr';
export const allowWrites = env.ALLOW_WRITES === 'true';
export const branchFilteringEnabled = env.BRANCH_FILTERING_ENABLED === 'true';
export const autoAssignmentEnabled = env.AUTO_ASSIGNMENT_ENABLED === 'true';
export const paymentFinalizationEnabled = env.PAYMENT_FINALIZATION_ENABLED === 'true';
