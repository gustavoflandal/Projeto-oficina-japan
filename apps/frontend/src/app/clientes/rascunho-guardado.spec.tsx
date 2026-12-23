import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { Rascunho } from '../../clientes/estado-do-painel';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { botoes, semInternos, textoVisivel } from './apoio-de-teste';
import { RascunhoGuardado } from './rascunho-guardado';

const rascunho: Rascunho = {
  nome: 'Gustavo Silva',
  telefone: '090-1234-5678',
  observacao: 'Carro chega amanhã cedo',
};

const desenhar = (dados: Rascunho = rascunho): string =>
  renderToStaticMarkup(<RascunhoGuardado textos={t} rascunho={dados} />);

describe('o que estava digitado quando a sessão caiu, à vista junto da entrada', () => {
  test('mostra cada campo digitado, com o rótulo, para copiar', () => {
    const texto = textoVisivel(desenhar());
    expect(texto).toContain(dicionarioPt['sessao.rascunho.titulo']);
    for (const trecho of [
      dicionarioPt['cliente.nome'],
      'Gustavo Silva',
      dicionarioPt['cliente.telefone'],
      '090-1234-5678',
      dicionarioPt['cliente.observacao'],
      'Carro chega amanhã cedo',
    ]) {
      expect(texto).toContain(trecho);
    }
  });

  test('é texto, e não formulário: daqui nada se grava', () => {
    const html = desenhar();
    expect(html).not.toMatch(/<input|<textarea|<form|<select/);
    expect(botoes(html)).toEqual([]);
  });

  test('campo vazio não aparece', () => {
    const texto = textoVisivel(desenhar({ nome: 'Gustavo Silva', telefone: '', observacao: '' }));
    expect(texto).not.toContain(dicionarioPt['cliente.telefone']);
    expect(texto).not.toContain(dicionarioPt['cliente.observacao']);
  });

  test('o texto digitado entra escapado, e a quebra de linha da observação é preservada', () => {
    const html = desenhar({ nome: '<b>x</b>', telefone: '', observacao: 'linha 1\nlinha 2' });
    expect(html).not.toContain('<b>');
    expect(html).toContain('linha 1\nlinha 2');
    expect(html).toMatch(/whitespace-pre-wrap/);
    expect(() => semInternos(html)).not.toThrow();
  });
});
