import { describe, it, expect } from 'vitest';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWebPushSender } from '../src/reminders/push.js';

describe('createWebPushSender', () => {
  it('generates VAPID keys on first use and reuses them', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'vapid-')), 'vapid.json');
    const a = createWebPushSender({ vapidPath: path });
    expect(existsSync(path)).toBe(true);
    expect(a.publicKey.length).toBeGreaterThan(40);
    expect(createWebPushSender({ vapidPath: path }).publicKey).toBe(a.publicKey);
  });
});
