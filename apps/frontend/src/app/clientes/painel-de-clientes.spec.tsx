import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { DEPOIS_DA_ENTRADA } from '../entrar/entrada-para-clientes';
import { semApagar, semInternos, textoVisivel } from './apoio-de-teste';
import { PainelDeClientes } from './painel-de-clientes';

describe('a tela de clientes antes de saber da sessão', () => {
  // O servidor do frontend desenha a página sem cookie e sem relógio: é isto que ele manda.
  const html = renderToStaticMarkup(<PainelDeClientes />);

  test('diz que está abrindo, e não mostra lista, formulário nem dado de ninguém', () => {
    expect(textoVisivel(html)).toBe(dicionarioPt['sessao.abrindo']);
    expect(html).not.toMatch(/<input|<button|<form/);
  });

  test('não mostra nada que dependa de papel antes de saber o papel', () => {
    expect(textoVisivel(html).toLowerCase()).not.toContain('arquiv');
    expect(() => semInternos(html)).not.toThrow();
    expect(() => semApagar(html)).not.toThrow();
  });

  test('a entrada leva à lista de clientes (DOC-02 §6)', () => {
    expect(DEPOIS_DA_ENTRADA).toBe('/clientes');
  });
});
