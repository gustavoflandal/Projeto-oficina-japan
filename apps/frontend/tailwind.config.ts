import type { Config } from 'tailwindcss';

// [PREMISSA: o produto ainda não tem paleta nem tipografia (LACUNA-010). Até haver decisão, as
//  telas usam as cores do chassi do portfólio e a fonte do próprio aparelho, que já traz os
//  caracteres japoneses e não pede chamada externa]
const configuracao: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        petroleo: '#0F3D3E',
        ambar: '#F5A623',
        tinta: '#10201C',
        nevoa: '#F3F5F4',
        alerta: '#B42318',
      },
    },
  },
  plugins: [],
};

export default configuracao;
