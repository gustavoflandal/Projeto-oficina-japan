// Testes do frontend: rodam em Node, sem navegador, sem rede e sem banco.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: {
    environment: 'node',
    // De propósito fora de JST: o navegador do usuário pode estar em qualquer fuso, e a
    // formatação de data (RG-004) não pode depender dele. Um teste confere que este valor vale.
    env: { TZ: 'America/Sao_Paulo' },
    include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
  },
});
