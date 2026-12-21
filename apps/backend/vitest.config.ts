// Testes unitários: rodam sem banco e sem rede.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // RG-004: data operacional em JST.
    env: { TZ: 'Asia/Tokyo' },
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    exclude: ['node_modules', 'dist', 'test/integracao/**'],
  },
});
