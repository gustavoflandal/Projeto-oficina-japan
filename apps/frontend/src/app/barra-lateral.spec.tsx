import { existsSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../i18n/dicionario-pt';
import { t } from '../i18n/textos';
import { BarraLateral } from './barra-lateral';
import { semInternos, textoVisivel } from './clientes/apoio-de-teste';
import { ENTRADAS_DA_BARRA } from './navegacao';

const desenhar = (atual = '/clientes', saindo = false): string =>
  renderToStaticMarkup(
    <BarraLateral textos={t} atual={atual} saindo={saindo} aoSair={() => undefined} />,
  );
const html = desenhar();

describe('barra lateral do balcão (ADR-0023, telas-e-navegacao.md)', () => {
  test('é navegação com nome, e mostra o que o sistema é', () => {
    expect(html).toMatch(/<nav[^>]*aria-label="[^"]+"/);
    expect(html).toContain(`aria-label="${dicionarioPt['navegacao.rotulo']}"`);
    expect(textoVisivel(html)).toContain(dicionarioPt['aplicacao.titulo']);
  });

  test('toda entrada leva a uma tela que EXISTE: nenhuma aponta para módulo que não foi construído', () => {
    expect(ENTRADAS_DA_BARRA.length).toBeGreaterThan(0);
    for (const entrada of ENTRADAS_DA_BARRA) {
      const pagina = new URL(`.${entrada.destino}/page.tsx`, import.meta.url).pathname;
      expect(existsSync(pagina), entrada.destino).toBe(true);
    }
  });

  test('hoje há clientes e veículos; OS, catálogo, shaken e configuração entram com o módulo', () => {
    expect(ENTRADAS_DA_BARRA.map((entrada) => entrada.destino)).toEqual(['/clientes', '/veiculos']);
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)];
    expect(links.map((achado) => [achado[1], textoVisivel(achado[2] ?? '')])).toEqual([
      ['/clientes', dicionarioPt['navegacao.clientes']],
      ['/veiculos', dicionarioPt['navegacao.veiculos']],
    ]);
  });

  test('não há entrada desabilitada nem promessa de "em breve"', () => {
    expect(html).not.toMatch(/aria-disabled/);
    expect(html).not.toMatch(/<a [^>]*disabled/);
    expect(textoVisivel(html)).not.toMatch(
      /em breve|shaken|catálogo|configuração|ordem de serviço/i,
    );
  });

  test('a tela em que se está vem marcada para leitor de tela, e não só por cor (RG-011)', () => {
    expect(html).toMatch(/<a [^>]*href="\/clientes"[^>]*aria-current="page"/);
    const fora = desenhar('/outra');
    expect(fora).not.toContain('aria-current');
  });

  test('há UM botão, e é o de sair', () => {
    const botoes = [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((achado) =>
      textoVisivel(achado[1] ?? ''),
    );
    expect(botoes).toEqual([dicionarioPt['navegacao.sair']]);
    expect(html).toMatch(/<button[^>]*type="button"/);
    expect(() => semInternos(html)).not.toThrow();
  });

  test('saindo: o botão fica desabilitado e diz que está saindo — um toque só', () => {
    const saindo = desenhar('/clientes', true);
    expect(saindo).toMatch(/<button[^>]*disabled=""/);
    expect(textoVisivel(saindo)).toContain(dicionarioPt['navegacao.saindo']);
    expect(html).not.toMatch(/<button[^>]*disabled=""/);
  });

  test('sair é botão, não link: nenhum endereço desloga por GET', () => {
    expect([...html.matchAll(/href="([^"]+)"/g)].map((achado) => achado[1])).toEqual([
      '/clientes',
      '/veiculos',
    ]);
  });

  test('balcão primeiro: a barra é lateral e fixa na tela grande, e vira faixa no alto no celular', () => {
    expect(html).toMatch(/lg:fixed/);
    expect(html).toMatch(/lg:w-60/);
  });
});
