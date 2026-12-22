import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { botoes, semInternos, textoVisivel } from './apoio-de-teste';
import { AvisoDeSessao } from './aviso-de-sessao';

const desenhar = (minutos: number): string =>
  renderToStaticMarkup(
    <AvisoDeSessao textos={t} minutos={minutos} aoEntrarDeNovo={() => undefined} />,
  );

describe('aviso de que a sessão está terminando', () => {
  test('diz em texto quantos minutos faltam, e que o que está digitado não se perde', () => {
    const texto = textoVisivel(desenhar(12));
    expect(texto).toContain('12 minutos');
    expect(texto).toContain(dicionarioPt['sessao.terminando.o-que-fazer']);
    expect(dicionarioPt['sessao.terminando.o-que-fazer']).toMatch(/digitado/);
  });

  test('um minuto vai no singular', () => {
    const texto = textoVisivel(desenhar(1));
    expect(texto).toContain(dicionarioPt['sessao.terminando.um']);
    expect(texto).not.toMatch(/1 minutos/);
  });

  test('oferece entrar de novo já, sem esperar a sessão cair', () => {
    expect(botoes(desenhar(5))).toEqual([dicionarioPt['sessao.entrar-de-novo']]);
  });

  test('é anúncio educado, em texto, e não só cor (RG-011)', () => {
    const html = desenhar(5);
    expect(html).toMatch(/role="status"/);
    expect(() => semInternos(html)).not.toThrow();
  });
});
