import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { SITUACOES_DA_TELA, TelaDeEntrada, type SituacaoDaTela } from './tela-de-entrada';

function desenhar(
  situacao: SituacaoDaTela,
  email = '',
  senha = '',
  correlacao?: string,
  aviso?: string,
): string {
  return renderToStaticMarkup(
    <TelaDeEntrada
      situacao={situacao}
      correlacao={correlacao}
      aviso={aviso}
      email={email}
      senha={senha}
      textos={t}
      aoMudarEmail={() => undefined}
      aoMudarSenha={() => undefined}
      aoEnviar={() => undefined}
    />,
  );
}

/** O texto que o usuário lê, sem as marcas. */
function textoVisivel(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('tela de entrada', () => {
  test('parada: título, email, senha e botão, sem aviso', () => {
    const html = desenhar('PARADA');
    expect(textoVisivel(html)).toBe(
      [
        dicionarioPt['entrar.titulo'],
        dicionarioPt['entrar.email'],
        dicionarioPt['entrar.senha'],
        dicionarioPt['entrar.enviar'],
      ].join(' '),
    );
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('autoComplete="current-password"');
  });

  test('recusada: uma frase só, a mesma para email inexistente e para senha errada', () => {
    const html = desenhar('RECUSADA', 'dono@oficina.example');
    expect(html).toContain(`role="alert"`);
    expect(textoVisivel(html)).toContain(dicionarioPt['entrar.erro.recusada']);
    // A tela só recebe a situação. Não existe entrada por onde "qual dos dois" pudesse chegar.
    expect(SITUACOES_DA_TELA.filter((s) => /RECUS|INEXIST|SENHA|EMAIL/.test(s))).toEqual([
      'RECUSADA',
    ]);
    // Nenhum dos dois campos é marcado como o culpado.
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain('aria-describedby');
  });

  test('os campos têm a mesma marcação em toda situação com formulário', () => {
    const campos = (html: string): string[] => html.match(/<input[^>]*>/g) ?? [];
    const parada = campos(desenhar('PARADA'));
    expect(parada).toHaveLength(2);
    for (const situacao of ['RECUSADA', 'INDISPONIVEL', 'FALTA_PREENCHER'] as const) {
      expect(campos(desenhar(situacao)), situacao).toEqual(parada);
    }
  });

  test.each([
    ['FALTA_PREENCHER', 'entrar.erro.preencher'],
    ['RECUSADA', 'entrar.erro.recusada'],
    ['INDISPONIVEL', 'entrar.erro.indisponivel'],
  ] as const)('%s mostra o aviso %s, uma vez', (situacao, chave) => {
    const texto = textoVisivel(desenhar(situacao));
    expect(texto.split(dicionarioPt[chave])).toHaveLength(2);
  });

  test('enviando: o botão fica desabilitado e diz que está entrando', () => {
    const html = desenhar('ENVIANDO', 'dono@oficina.example', 'x');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>/);
    expect(textoVisivel(html)).toContain(dicionarioPt['entrar.enviando']);
    expect(html).not.toContain('role="alert"');
  });

  test('entrou: confirma e tira o formulário da tela', () => {
    const html = desenhar('ENTROU');
    expect(textoVisivel(html)).toBe(
      `${dicionarioPt['entrar.titulo']} ${dicionarioPt['entrar.entrou']}`,
    );
    expect(html).toContain('role="status"');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<button');
  });

  test('todo texto visível, em toda situação, está no dicionário (RG-008)', () => {
    const conhecidos = new Set<string>(Object.values(dicionarioPt));
    for (const situacao of SITUACOES_DA_TELA) {
      const html = desenhar(situacao);
      const trechos = [...html.matchAll(/>([^<]+)</g)].map((m) => (m[1] ?? '').trim());
      for (const trecho of trechos.filter((x) => x !== '')) {
        expect(conhecidos.has(trecho), `${situacao}: "${trecho}"`).toBe(true);
      }
    }
  });

  test('nenhuma chave de dicionário, código de erro ou identificador na marcação (RG-010)', () => {
    for (const situacao of SITUACOES_DA_TELA) {
      const html = desenhar(situacao, 'dono@oficina.example', 'senha-de-ensaio');
      for (const chave of Object.keys(dicionarioPt)) expect(html).not.toContain(chave);
      expect(html).not.toMatch(/data-/);
      expect(html).not.toMatch(/[A-Z]{2,4}_[A-Z0-9_]{3,}/);
      expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i);
      expect(html).not.toContain(situacao);
    }
  });

  describe('código para o suporte (RG-010)', () => {
    const CODIGO = '0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10';

    test('indisponível com código: a frase do dicionário e o código, dentro do aviso', () => {
      const html = desenhar('INDISPONIVEL', 'dono@oficina.example', '', CODIGO);
      const aviso = /<div role="alert"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? '';
      expect(textoVisivel(aviso)).toBe(
        [
          dicionarioPt['entrar.erro.indisponivel'],
          dicionarioPt['entrar.erro.codigo-para-o-suporte'],
          CODIGO,
        ].join(' '),
      );
      expect(html.split(CODIGO)).toHaveLength(2);
    });

    test('indisponível sem código: só a frase, sem falar em código', () => {
      const html = desenhar('INDISPONIVEL', 'dono@oficina.example');
      expect(textoVisivel(html)).toContain(dicionarioPt['entrar.erro.indisponivel']);
      expect(textoVisivel(html)).not.toContain(dicionarioPt['entrar.erro.codigo-para-o-suporte']);
    });

    test.each(SITUACOES_DA_TELA.filter((situacao) => situacao !== 'INDISPONIVEL'))(
      'em %s o código não aparece, mesmo que sobre de uma tentativa anterior',
      (situacao) => {
        const html = desenhar(situacao, 'dono@oficina.example', '', CODIGO);
        expect(html).not.toContain(CODIGO);
        expect(textoVisivel(html)).not.toContain(dicionarioPt['entrar.erro.codigo-para-o-suporte']);
      },
    );
  });

  test('a senha digitada não aparece em lugar nenhum além do próprio campo', () => {
    const html = desenhar('RECUSADA', 'dono@oficina.example', 'senha-de-ensaio');
    expect(html.split('senha-de-ensaio')).toHaveLength(2);
    expect(html).toMatch(/<input[^>]*type="password"[^>]*value="senha-de-ensaio"/);
  });

  describe('aviso de quem chegou aqui sem pedir: a sessão terminou no meio do trabalho', () => {
    const AVISO = dicionarioPt['sessao.encerrada.com-rascunho'];

    test('o aviso aparece em texto, uma vez, antes dos campos, e não como erro', () => {
      const html = desenhar('PARADA', '', '', undefined, AVISO);
      expect(textoVisivel(html).split(AVISO)).toHaveLength(2);
      expect(html.indexOf(AVISO)).toBeLessThan(html.indexOf('<input'));
      expect(html).toMatch(/<p role="status"[^>]*>/);
      expect(html).not.toContain('role="alert"');
    });

    test('o aviso diz o que a tela faz: o digitado fica à vista para copiar, e o formulário vem limpo', () => {
      expect(AVISO).toMatch(/copiar/);
      expect(AVISO).toMatch(/limpo/);
    });

    test('o aviso continua lá quando a senha é recusada', () => {
      const html = desenhar('RECUSADA', 'dono@oficina.example', '', undefined, AVISO);
      expect(textoVisivel(html)).toContain(AVISO);
      expect(textoVisivel(html)).toContain(dicionarioPt['entrar.erro.recusada']);
    });

    test('sem aviso, nada muda na tela de entrada', () => {
      expect(desenhar('PARADA')).not.toContain('role="status"');
    });
  });
});
