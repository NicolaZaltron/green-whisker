globalThis.__DEV__ ??= false;

import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
