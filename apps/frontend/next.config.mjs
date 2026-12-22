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
