import type { CivilIdProblem } from '@/lib/civil-id';
import type { TFunction } from '@/lib/i18n/translate';

/** Patient-facing text for a Civil ID validation problem or API error code. */
export function civilIdErrorMessage(code: CivilIdProblem | 'in_use' | string, t: TFunction): string {
  switch (code) {
    case 'length':
    case 'century':
    case 'birth_date':
    case 'checksum':
    case 'empty':
      return t(`civil.err.${code}` as const);
    case 'in_use':
      return t('civil.err.in_use');
    default:
      return t('civil.err.generic');
  }
}
