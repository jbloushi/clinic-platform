import type { CalendarConnection } from '@prisma/client';
import { decryptJson } from '@/lib/crypto';
import { CalDavDriver, type CalDavCredentials } from './caldav';
import { GoogleDriver } from './google';
import type { CalendarDriver } from './types';

/** The driver for a saved connection, with its credentials decrypted. */
export function driverFor(connection: Pick<CalendarConnection, 'provider' | 'credentialsEnc' | 'calendarRef'>): CalendarDriver {
  if (connection.provider === 'google') {
    const { refreshToken } = decryptJson<{ refreshToken: string }>(connection.credentialsEnc);
    return new GoogleDriver(refreshToken, connection.calendarRef || 'primary');
  }
  const creds = decryptJson<CalDavCredentials>(connection.credentialsEnc);
  return new CalDavDriver(creds, connection.calendarRef);
}
