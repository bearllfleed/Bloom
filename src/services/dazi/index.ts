import type { DaziClient } from '@/domain/dazi/contract';

import { createDaziClient } from './client';

export const daziClient: DaziClient = createDaziClient();

export { createDaziClient, type DaziClientDeps } from './client';
export { resolveDaziConfig, type DaziConfig } from './config';
export { DaziTransportError, postDaziCommand } from './transport';
