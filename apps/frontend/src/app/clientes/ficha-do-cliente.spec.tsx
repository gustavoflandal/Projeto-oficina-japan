import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { FichaDoCliente as Ficha } from '../../clientes/clientes';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import { chaveDoCodigo } from '../../clientes/texto-do-codigo';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import type { Papel } from '../../sessao/ler-sessao';
import {
  botoes,
  fichaDaYamada,
  ID_DA_YAMADA,
  semApagar,
  semInternos,
  textoVisivel,
} from './apoio-de-teste';
import { FichaDoCliente } from './ficha-do-cliente';

function desenhar(
  papel: Papel,
  ficha: Ficha = fichaDaYamada,
  extra: { ocupada?: boolean; falha?: FalhaDaTela | null } = {},
): string {
  return renderToStaticMarkup(
    <FichaDoCliente
      textos={t}
      papel={papel}
      ficha={ficha}
      ocupada={extra.ocupada ?? false}
      falha={extra.falha ?? null}
      aoEditar={() => undefined}
      aoArquivar={() => undefined}
      aoDesarquivar={() => undefined}
      aoVoltar={() => undefined}
    />,
  );
}

const arquivada: Ficha = { ...fichaDaYamada, arquivado: true };
const PAPEIS = ['dono', 'mecanico'] as const;
const ARQUIVAR = dicionarioPt['cliente.arquivar'];
const DESARQUIVAR = dicionarioPt['cliente.desarquivar'];

describe('ficha do cliente (DOC-02 §6)', () => {
  test('mostra os dados do cliente e quantos veículos ele tem', () => {
    const texto = textoVisivel(desenhar('dono'));
    for (const trecho of ['山田太郎', '090-1234-5678', 'Prefere ligação à tarde', '2 veículos']) {
      expect(texto).toContain(trecho);
    }
  });

  test('campo sem valor diz que não foi informado, em vez de sumir ou mostrar "null"', () => {
    const texto = textoVisivel(
      desenhar('dono', { ...fichaDaYamada, telefone: null, observacao: null }),
    );
    expect(texto).not.toMatch(/null|undefined/);
    expect(texto.split(dicionarioPt['cliente.sem-valor']).length - 1).toBe(2);
  });

  test.each(PAPEIS)('papel %s: sem identificador interno, chave ou código (RG-010)', (papel) => {
    for (const ficha of [fichaDaYamada, arquivada]) {
      const html = desenhar(papel, ficha);
      expect(() => semInternos(html)).not.toThrow();
      expect(html).not.toContain(ID_DA_YAMADA);
    }
  });

  test.each(PAPEIS)(
    'papel %s: não existe botão de apagar, arquivada ou não (RN-02-007)',
    (papel) => {
      for (const ficha of [fichaDaYamada, arquivada]) {
        expect(() => semApagar(desenhar(papel, ficha))).not.toThrow();
      }
    },
  );

  test('não mostra leitura: o campo saiu do cadastro (ADR-0022)', () => {
    const html = desenhar('dono', { ...fichaDaYamada, leitura: 'ヤマダタロウ' } as Ficha);
    expect(html).not.toContain('ヤマダタロウ');
    expect(textoVisivel(html)).not.toMatch(/leitura|kana/i);
  });

  test('não mostra valor, faturamento nem dinheiro nenhum: isso é do DOC-05', () => {
    expect(textoVisivel(desenhar('dono'))).not.toMatch(/¥|valor|faturamento|total/i);
  });
});

describe('arquivar é só do dono (RN-02-009 [INVIOLÁVEL])', () => {
  test('o dono vê arquivar na ficha ativa, e não vê desarquivar', () => {
    const rotulos = botoes(desenhar('dono'));
    expect(rotulos).toContain(ARQUIVAR);
    expect(rotulos).not.toContain(DESARQUIVAR);
  });

  test('o dono vê desarquivar na ficha arquivada, e não vê arquivar', () => {
    const rotulos = botoes(desenhar('dono', arquivada));
    expect(rotulos).toContain(DESARQUIVAR);
    expect(rotulos).not.toContain(ARQUIVAR);
  });

  test('o mecânico não vê arquivar nem desarquivar, em ficha nenhuma', () => {
    for (const ficha of [fichaDaYamada, arquivada]) {
      const rotulos = botoes(desenhar('mecanico', ficha));
      expect(rotulos).not.toContain(ARQUIVAR);
      expect(rotulos).not.toContain(DESARQUIVAR);
      expect(rotulos).toEqual([dicionarioPt['cliente.editar'], dicionarioPt['cliente.voltar']]);
    }
  });

  test('o mecânico edita a ficha, arquivada ou não (RN-02-010, RN-02-014)', () => {
    expect(botoes(desenhar('mecanico'))).toContain(dicionarioPt['cliente.editar']);
    expect(botoes(desenhar('mecanico', arquivada))).toContain(dicionarioPt['cliente.editar']);
  });

  test.each(PAPEIS)(
    'papel %s: a ficha arquivada abre MARCADA EM TEXTO (RN-02-014, RG-011)',
    (papel) => {
      expect(textoVisivel(desenhar(papel, arquivada))).toContain(
        dicionarioPt['cliente.arquivado.aviso'],
      );
      expect(textoVisivel(desenhar(papel))).not.toContain(dicionarioPt['cliente.arquivado.aviso']);
    },
  );

  test('ocupada: os botões que gravam ficam desabilitados', () => {
    const html = desenhar('dono', fichaDaYamada, { ocupada: true });
    expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${ARQUIVAR}<`));
  });

  test('recusa por falta de permissão aparece em texto, não em código', () => {
    const chave = chaveDoCodigo('SEG_SEM_PERMISSAO');
    const html = desenhar('mecanico', fichaDaYamada, { falha: { chave } });
    expect(textoVisivel(html)).toContain(dicionarioPt[chave]);
    expect(html).toContain('role="alert"');
    expect(() => semInternos(html)).not.toThrow();
  });
});
