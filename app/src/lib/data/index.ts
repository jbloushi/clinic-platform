import { dataProviderKind } from '@/lib/env';
import type { DataProvider } from './provider';
import { openemrProvider } from './openemr/provider';
import { mockProvider } from './mock/provider';
import { databaseProvider } from './database/provider';

/**
 * Server-only factory. Never import from client components.
 * Selection happens only on the server and requires no UI changes.
 */
export function getDataProvider(): DataProvider {
  switch (dataProviderKind) {
    case 'mock':
      return mockProvider;
    case 'database':
      return databaseProvider;
    default:
      return openemrProvider;
  }
}
