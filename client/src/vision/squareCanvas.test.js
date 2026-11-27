import { describe, it, expect } from 'vitest';
import { squareCanvas } from './pills.js';

describe('squareCanvas', () => {
  it('refuses a camera frame that has no size yet', () => {
    expect(() => squareCanvas({ videoWidth: 0, videoHeight: 0 }, 224)).toThrow('Camera is not ready yet');
  });
});
