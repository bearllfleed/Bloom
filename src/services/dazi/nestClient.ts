import { newId } from '@/utils/id';
import { accountClient } from './accountClient';
import { resolveAccountConfig } from './accountConfig';
import { createAccountNestClient } from './accountNest';
import { nestClient as legacy } from './nestLegacy';
import { manualRecovery, recoveryScope, watchRecovery } from './recoveryRuntime';

export { createNestClient, defaultEnsureDatasetKey, type NestClientDeps } from './nestLegacy';

// Never fall back to a V2 identity after an email logout or network failure.
export const nestClient = resolveAccountConfig().configured
  ? createAccountNestClient(accountClient, manualRecovery, recoveryScope, legacy.projects, newId, watchRecovery)
  : legacy;
