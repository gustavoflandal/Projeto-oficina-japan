import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { botoes, semInternos, textoVisivel } from './apoio-de-teste';
import { AvisoDeSessao } from './aviso-de-sessao';

const desenhar = (minutos: number): string =>
  renderToStaticMarkup(<AvisoDeSessao textos={t} minutos={minutos} />);

describe('aviso de que a sessão está terminando', () => {
  test('diz em texto quantos minutos faltam, e manda gravar ANTES', () => {
    const texto = textoVisivel(desenhar(12));
    expect(texto).toContain('12 minutos');
    expect(texto).toContain(dicionarioPt['sessao.terminando.o-que-fazer']);
    expect(dicionarioPt['sessao.terminando.o-que-fazer']).toMatch(/Grave/);
  });

  test('não promete o que a tela não cumpre mais: depois de entrar de novo, o formulário vem limpo', () => {
    expect(dicionarioPt['sessao.terminando.o-que-fazer']).toMatch(/limpo/);
    expect(dicionarioPt['sessao.terminando.o-que-fazer']).not.toMatch(/continua na tela/);
  });

  test('um minuto vai no singular', () => {
    const texto = textoVisivel(desenhar(1));
    expect(texto).toContain(dicionarioPt['sessao.terminando.um']);
    expect(texto).not.toMatch(/1 minutos/);
  });

  test('não oferece entrar de novo já: entrar de novo é sessão nova, e apagaria o que está digitado', () => {
    expect(botoes(desenhar(5))).toEqual([]);
  });

  test('é anúncio educado, em texto, e não só cor (RG-011)', () => {
    const html = desenhar(5);
    expect(html).toMatch(/role="status"/);
    expect(() => semInternos(html)).not.toThrow();
  });
});
