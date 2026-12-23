import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { Cliente } from '../../clientes/clientes';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import type { Papel } from '../../sessao/ler-sessao';
import {
  botoes,
  gustavo,
  ID_DA_YAMADA,
  ID_DO_GUSTAVO,
  semApagar,
  semInternos,
  textoVisivel,
  yamada,
} from './apoio-de-teste';
import { ListaDeClientes } from './lista-de-clientes';

interface Opcoes {
  readonly papel?: Papel;
  readonly clientes?: readonly Cliente[] | null;
  readonly cortada?: boolean;
  readonly busca?: string;
  readonly buscaAplicada?: string;
  readonly incluirArquivados?: boolean;
  readonly falha?: FalhaDaTela | null;
}

function desenhar(opcoes: Opcoes = {}): string {
  return renderToStaticMarkup(
    <ListaDeClientes
      textos={t}
      papel={opcoes.papel ?? 'dono'}
      clientes={opcoes.clientes === undefined ? [yamada, gustavo] : opcoes.clientes}
      cortada={opcoes.cortada ?? false}
      busca={opcoes.busca ?? ''}
      buscaAplicada={opcoes.buscaAplicada ?? ''}
      incluirArquivados={opcoes.incluirArquivados ?? false}
      falha={opcoes.falha ?? null}
      aoMudarBusca={() => undefined}
      aoProcurar={() => undefined}
      aoVerTodos={() => undefined}
      aoTentarDeNovo={() => undefined}
      aoMudarArquivados={() => undefined}
      aoAbrir={() => undefined}
      aoCadastrar={() => undefined}
    />,
  );
}

const PAPEIS = ['dono', 'mecanico'] as const;

describe('lista de clientes (DOC-02 §6)', () => {
  test('mostra nome, telefone e quantos veículos tem', () => {
    const texto = textoVisivel(desenhar());
    expect(texto).toContain('山田太郎');
    expect(texto).toContain('090-1234-5678');
    expect(texto).toContain('2 veículos');
    expect(texto).toContain('Gustavo Silva');
    expect(texto).toContain(dicionarioPt['clientes.veiculos.nenhum']);
  });

  test.each([
    [0, dicionarioPt['clientes.veiculos.nenhum']],
    [1, dicionarioPt['clientes.veiculos.um']],
    [2, '2 veículos'],
    [37, '37 veículos'],
  ])('%i veículo(s) aparece como "%s"', (veiculos, esperado) => {
    expect(textoVisivel(desenhar({ clientes: [{ ...yamada, veiculos }] }))).toContain(esperado);
  });

  test('quem não tem telefone aparece sem linha vazia e sem "null"', () => {
    const html = desenhar({ clientes: [gustavo] });
    expect(textoVisivel(html)).not.toMatch(/null|undefined/);
    expect(textoVisivel(html)).toContain(dicionarioPt['clientes.sem-telefone']);
  });

  test.each(PAPEIS)(
    'papel %s: não mostra identificador interno, chave nem código (RG-010)',
    (papel) => {
      const html = desenhar({ papel, incluirArquivados: papel === 'dono' });
      expect(() => semInternos(html)).not.toThrow();
      expect(html).not.toContain(ID_DA_YAMADA);
      expect(html).not.toContain(ID_DO_GUSTAVO);
    },
  );

  test.each(PAPEIS)('papel %s: não existe botão nem texto de apagar (RN-02-007)', (papel) => {
    const html = desenhar({ papel, clientes: [yamada, { ...gustavo, arquivado: true }] });
    expect(() => semApagar(html)).not.toThrow();
  });

  test('cada cliente é um botão que abre a ficha, e há o de cadastrar', () => {
    const rotulos = botoes(desenhar());
    expect(rotulos.filter((rotulo) => rotulo.includes('山田太郎'))).toHaveLength(1);
    expect(rotulos.filter((rotulo) => rotulo.includes('Gustavo Silva'))).toHaveLength(1);
    expect(rotulos).toContain(dicionarioPt['clientes.cadastrar']);
  });

  test('o texto do cliente entra escapado: nome com marcação não vira marcação', () => {
    const html = desenhar({ clientes: [{ ...gustavo, nome: '<img src=x onerror=alert(1)>' }] });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('lista cortada (RN-02-012)', () => {
  test('cortada: a tela DIZ que há mais clientes e que o resto se acha procurando', () => {
    const html = desenhar({ cortada: true });
    const aviso = /<p role="status"[^>]*>(.*?)<\/p>/s.exec(html)?.[1] ?? '';
    expect(textoVisivel(aviso)).toBe(dicionarioPt['clientes.cortada']);
    expect(dicionarioPt['clientes.cortada']).toMatch(/não mostra todos/);
    expect(dicionarioPt['clientes.cortada']).toMatch(/procure/);
  });

  test('não cortada: o aviso não aparece', () => {
    expect(textoVisivel(desenhar({ cortada: false }))).not.toContain(
      dicionarioPt['clientes.cortada'],
    );
  });

  test('o aviso de corte vem ANTES da lista: quem só olha o começo da tela o lê', () => {
    const html = desenhar({ cortada: true });
    expect(html.indexOf(dicionarioPt['clientes.cortada'])).toBeGreaterThan(-1);
    expect(html.indexOf(dicionarioPt['clientes.cortada'])).toBeLessThan(html.indexOf('山田太郎'));
  });

  test('cortada com busca aplicada também avisa: a busca pode casar mais do que cabe', () => {
    expect(textoVisivel(desenhar({ cortada: true, buscaAplicada: 'a' }))).toContain(
      dicionarioPt['clientes.cortada'],
    );
  });
});

describe('arquivados na lista (RN-02-013 [INVIOLÁVEL])', () => {
  test('o dono vê a opção de incluir arquivados', () => {
    const html = desenhar({ papel: 'dono' });
    expect(html).toMatch(/<input[^>]*type="checkbox"/);
    expect(textoVisivel(html)).toContain(dicionarioPt['clientes.arquivados.incluir']);
  });

  test('o mecânico NÃO vê a opção — nem o controle, nem o texto', () => {
    const html = desenhar({ papel: 'mecanico' });
    expect(html).not.toMatch(/type="checkbox"/);
    expect(textoVisivel(html)).not.toContain(dicionarioPt['clientes.arquivados.incluir']);
    expect(textoVisivel(html).toLowerCase()).not.toContain('arquivad');
  });

  test('mecânico com o estado marcado por engano continua sem ver a opção', () => {
    const html = desenhar({ papel: 'mecanico', incluirArquivados: true });
    expect(html).not.toMatch(/type="checkbox"/);
    expect(textoVisivel(html).toLowerCase()).not.toContain('arquivad');
  });

  test('cliente arquivado vem marcado EM TEXTO, e só ele (RG-011)', () => {
    const html = desenhar({
      papel: 'dono',
      incluirArquivados: true,
      clientes: [yamada, { ...gustavo, arquivado: true }],
    });
    const itens = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map((achado) =>
      textoVisivel(achado[1] ?? ''),
    );
    expect(itens).toHaveLength(2);
    expect(itens[0]).not.toContain(dicionarioPt['clientes.arquivado']);
    expect(itens[1]).toContain(dicionarioPt['clientes.arquivado']);
  });

  test('a caixa reflete o estado: marcada quando o dono pediu os arquivados', () => {
    expect(desenhar({ papel: 'dono', incluirArquivados: true })).toMatch(
      /<input[^>]*type="checkbox"[^>]*checked=""/,
    );
    expect(desenhar({ papel: 'dono', incluirArquivados: false })).not.toMatch(/checked=""/);
  });
});

describe('lista no balcão (ADR-0023)', () => {
  test('as colunas têm cabeçalho em texto: nome, telefone e veículos', () => {
    const html = desenhar();
    const cabecalho = /<div aria-hidden="true"[^>]*>(.*?)<\/div>/s.exec(html)?.[1] ?? '';
    expect(textoVisivel(cabecalho)).toBe(
      [
        dicionarioPt['cliente.nome'],
        dicionarioPt['cliente.telefone'],
        dicionarioPt['cliente.veiculos'],
      ].join(' '),
    );
  });

  test('lista vazia ou carregando não mostra cabeçalho de coluna', () => {
    expect(desenhar({ clientes: [] })).not.toContain('aria-hidden');
    expect(desenhar({ clientes: null })).not.toContain('aria-hidden');
  });

  test('a lista não mostra leitura de ninguém, nem que a API mande uma (ADR-0022)', () => {
    const comSobra = { ...yamada, leitura: 'ヤマダタロウ' };
    expect(desenhar({ clientes: [comSobra] })).not.toContain('ヤマダタロウ');
  });
});

describe('busca e estados da lista', () => {
  test('o campo de busca tem rótulo, limita o tamanho e mostra o que foi digitado', () => {
    const html = desenhar({ busca: 'silva' });
    expect(html).toMatch(/<input[^>]*type="search"[^>]*maxLength="200"[^>]*value="silva"/);
    // ADR-0022: procura-se por nome ou telefone; leitura não existe mais.
    expect(dicionarioPt['clientes.busca.rotulo']).not.toMatch(/leitura/i);
    expect(textoVisivel(html)).toContain(dicionarioPt['clientes.busca.rotulo']);
    expect(botoes(html)).toContain(dicionarioPt['clientes.busca.procurar']);
  });

  test('carregando: diz que está carregando, e não que a oficina não tem cliente', () => {
    const texto = textoVisivel(desenhar({ clientes: null }));
    expect(texto).toContain(dicionarioPt['clientes.carregando']);
    expect(texto).not.toContain(dicionarioPt['clientes.vazia']);
  });

  test('vazia sem busca e vazia com busca dizem coisas diferentes', () => {
    expect(textoVisivel(desenhar({ clientes: [] }))).toContain(dicionarioPt['clientes.vazia']);
    const comBusca = textoVisivel(desenhar({ clientes: [], buscaAplicada: 'zzz' }));
    expect(comBusca).toContain(dicionarioPt['clientes.vazia.busca']);
    expect(comBusca).not.toContain(dicionarioPt['clientes.vazia']);
  });

  test('com busca aplicada há como voltar a ver todos; sem busca, não', () => {
    expect(botoes(desenhar({ buscaAplicada: 'silva' }))).toContain(
      dicionarioPt['clientes.busca.ver-todos'],
    );
    expect(botoes(desenhar())).not.toContain(dicionarioPt['clientes.busca.ver-todos']);
  });

  test('falha ao carregar: há um botão de tentar de novo, e NÃO sobra um cartão branco vazio', () => {
    const html = desenhar({ clientes: null, falha: { chave: 'erro.indisponivel' } });
    expect(botoes(html)).toContain(dicionarioPt['falha.tentar-de-novo']);
    // O cartão da lista não é desenhado sem nada dentro.
    expect(html).not.toMatch(/<section[^>]*>\s*<\/section>/);
    expect(html).not.toContain('<ul');
  });

  test('tentar de novo só aparece quando a lista não veio: falha com a lista na tela não o mostra', () => {
    const comLista = desenhar({ falha: { chave: 'erro.sair' } });
    expect(botoes(comLista)).not.toContain(dicionarioPt['falha.tentar-de-novo']);
    expect(textoVisivel(comLista)).toContain('山田太郎');
    expect(botoes(desenhar({ clientes: null }))).not.toContain(
      dicionarioPt['falha.tentar-de-novo'],
    );
    expect(botoes(desenhar())).not.toContain(dicionarioPt['falha.tentar-de-novo']);
  });

  test('falha ao carregar aparece em texto, com o código para o suporte', () => {
    const html = desenhar({
      clientes: null,
      falha: { chave: 'erro.indisponivel', correlacao: 'abc-12345-xyz' },
    });
    const aviso = /<div role="alert"[^>]*>(.*?)<\/div>/s.exec(html)?.[1] ?? '';
    expect(textoVisivel(aviso)).toBe(
      [
        dicionarioPt['erro.indisponivel'],
        dicionarioPt['erro.codigo-para-o-suporte'],
        'abc-12345-xyz',
      ].join(' '),
    );
    expect(textoVisivel(html)).not.toContain(dicionarioPt['clientes.carregando']);
  });
});
