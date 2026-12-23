import { readFileSync } from 'node:fs';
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

describe('o componente não guarda lógica: o que é ordem mora no controle, que tem teste', () => {
  const fonte = readFileSync(new URL('./painel-de-clientes.tsx', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  test('nenhum pedido sai daqui: o componente não importa os módulos que falam com a rede', () => {
    const importados = [...fonte.matchAll(/from '([^']+)'/g)].map((achado) => achado[1]);
    for (const proibido of [
      '../../clientes/clientes',
      '../../sessao/sair',
      '../../sessao/ler-sessao',
      '../../entrada/renovar',
      '../../entrada/entrar',
    ]) {
      expect(importados, proibido).not.toContain(proibido);
    }
    expect(importados).toContain('../../clientes/controle-do-painel');
  });

  test('o único `fetch` é o que é entregue ao controle, e não há promessa encadeada aqui', () => {
    expect(fonte.match(/\bfetch\(/g)).toHaveLength(1);
    expect(fonte).not.toMatch(/\.then\(|\bawait\b|useRef|useReducer/);
  });

  test('o estado não é alterado daqui: o componente não importa o redutor', () => {
    expect(fonte).not.toMatch(/\breduzir\b|\bdespachar\b/);
  });
});
