// Testes de integração: PostgreSQL 16 real (proibido simular).
// Variável obrigatória: TESTE_BANCO_URL_ADMIN.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // RG-004: data operacional em JST.
    env: { TZ: 'Asia/Tokyo' },
    include: ['test/integracao/**/*.spec.ts'],
    exclude: ['node_modules', 'dist'],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Os arquivos compartilham o mesmo banco; rodar em série evita interferência.
    fileParallelism: false,
  },
});
