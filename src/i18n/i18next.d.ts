import 'i18next';

import type { DEFAULT_NS, resources } from './resources';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof DEFAULT_NS;
    resources: (typeof resources)['zh-Hans'];
    returnNull: false;
  }
}
