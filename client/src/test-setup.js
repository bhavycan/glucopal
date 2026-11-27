// jest-dom matchers, registered on this vitest instance (vitest 5 bundles its own expect,
// so '@testing-library/jest-dom/vitest' would extend a different copy).
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

expect.extend(matchers);
afterEach(() => { cleanup(); globalThis.localStorage?.clear(); });
