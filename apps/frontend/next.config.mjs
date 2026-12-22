/*
 * [DEBITO: `output: 'standalone'` gera um servidor próprio em .next/standalone, e o script `start`
 *  do package.json chama `next start`, que o Next avisa não servir com essa saída. Falta decidir
 *  como o frontend sobe em produção — `node .next/standalone/apps/frontend/server.js`, com a cópia
 *  de .next/static — e alinhar o script, o Dockerfile e o compose, que ainda não têm o frontend —
 *  sessão-alvo: sessão de implantação]
 */
/** @type {import('next').NextConfig} */
const configuracao = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // A tela de entrada não pode ser embutida em página de terceiro, nem contar de onde veio.
  async headers() {
    return [
      {
        source: '/:caminho*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default configuracao;
