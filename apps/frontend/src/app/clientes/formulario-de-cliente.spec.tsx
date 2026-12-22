import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { Cliente } from '../../clientes/clientes';
import type { FalhaDaTela, Rascunho } from '../../clientes/estado-do-painel';
import { chaveDoCodigo } from '../../clientes/texto-do-codigo';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { botoes, gustavo, semApagar, semInternos, textoVisivel, yamada } from './apoio-de-teste';
import { FormularioDeCliente, LIMITES_DOS_CAMPOS } from './formulario-de-cliente';

const VAZIO: Rascunho = { nome: '', leitura: '', telefone: '', observacao: '' };

interface Opcoes {
  readonly modo?: 'CADASTRO' | 'EDICAO';
  readonly rascunho?: Rascunho;
  readonly arquivado?: boolean;
  readonly parecidos?: readonly Cliente[];
  readonly parecidosCortados?: boolean;
  readonly falha?: FalhaDaTela | null;
  readonly enviando?: boolean;
}

function desenhar(opcoes: Opcoes = {}): string {
  return renderToStaticMarkup(
    <FormularioDeCliente
      textos={t}
      modo={opcoes.modo ?? 'CADASTRO'}
      rascunho={opcoes.rascunho ?? VAZIO}
      arquivado={opcoes.arquivado ?? false}
      parecidos={{ clientes: opcoes.parecidos ?? [], cortada: opcoes.parecidosCortados ?? false }}
      falha={opcoes.falha ?? null}
      enviando={opcoes.enviando ?? false}
      aoMudar={() => undefined}
      aoSairDoCampo={() => undefined}
      aoEnviar={() => undefined}
      aoCancelar={() => undefined}
    />,
  );
}

const campo = (html: string, id: string): string =>
  new RegExp(`<(?:input|textarea)[^>]* id="${id}"[^>]*>`).exec(html)?.[0] ?? '';

describe('cadastro e edição de cliente (DOC-02 §6)', () => {
  test('tem nome, leitura, telefone e observação — e só eles', () => {
    const html = desenhar();
    const ids = [...html.matchAll(/<(?:input|textarea|select)[^>]* id="([^"]+)"/g)].map((a) => a[1]);
    expect(ids).toEqual(['nome', 'leitura', 'telefone', 'observacao']);
    // Não aparece: endereço, situação de crédito, campo de idioma.
    expect(html).not.toMatch(/<select/);
    expect(textoVisivel(html)).not.toMatch(/endereço|crédito|idioma/i);
    for (const chave of ['cliente.nome', 'cliente.leitura', 'cliente.telefone', 'cliente.observacao'] as const) {
      expect(textoVisivel(html)).toContain(dicionarioPt[chave]);
    }
  });

  test('todo campo tem rótulo ligado a ele', () => {
    const html = desenhar();
    for (const id of ['nome', 'leitura', 'telefone', 'observacao']) {
      expect(html).toMatch(new RegExp(`<label[^>]*for="${id}"`));
    }
  });

  test('os campos limitam o tamanho: a API recusa o excesso sem dizer qual campo', () => {
    const html = desenhar();
    expect(LIMITES_DOS_CAMPOS).toEqual({ nome: 200, leitura: 200, telefone: 50, observacao: 2000 });
    expect(campo(html, 'nome')).toContain('maxLength="200"');
    expect(campo(html, 'leitura')).toContain('maxLength="200"');
    expect(campo(html, 'telefone')).toContain('maxLength="50"');
    expect(campo(html, 'observacao')).toContain('maxLength="2000"');
  });

  test('os limites da tela são os mesmos do backend', async () => {
    const fonte = await import('node:fs').then((fs) =>
      fs.readFileSync(
        new URL('../../../../backend/src/cadastro/cliente.service.ts', import.meta.url),
        'utf8',
      ),
    );
    const declarado = /export const LIMITES = (\{[^}]+\}) as const;/.exec(fonte)?.[1];
    expect(declarado).toBeDefined();
    const doBackend = Object.fromEntries(
      [...declarado!.matchAll(/(\w+): (\d+)/g)].map((a) => [a[1], Number(a[2])]),
    );
    expect(doBackend).toEqual(LIMITES_DOS_CAMPOS);
  });

  test('mostra o que foi digitado, cada valor no seu campo', () => {
    const html = desenhar({
      rascunho: { nome: '山田太郎', leitura: 'ヤマダタロウ', telefone: '090-1234-5678', observacao: 'linha 1\nlinha 2' },
    });
    expect(campo(html, 'nome')).toContain('value="山田太郎"');
    expect(campo(html, 'leitura')).toContain('value="ヤマダタロウ"');
    expect(campo(html, 'telefone')).toContain('value="090-1234-5678"');
    expect(html).toMatch(/<textarea[^>]* id="observacao"[^>]*>linha 1\nlinha 2<\/textarea>/);
  });

  test('a leitura explica, antes de qualquer erro, que aceita só kana', () => {
    expect(textoVisivel(desenhar())).toContain(dicionarioPt['cliente.leitura.ajuda']);
    expect(dicionarioPt['cliente.leitura.ajuda']).toMatch(/kana/);
  });

  test('cadastro e edição têm títulos diferentes, e os dois gravam e cancelam', () => {
    const cadastro = desenhar({ modo: 'CADASTRO' });
    const edicao = desenhar({ modo: 'EDICAO' });
    expect(textoVisivel(cadastro)).toContain(dicionarioPt['cliente.cadastro.titulo']);
    expect(textoVisivel(edicao)).toContain(dicionarioPt['cliente.edicao.titulo']);
    for (const html of [cadastro, edicao]) {
      expect(botoes(html)).toEqual([dicionarioPt['cliente.gravar'], dicionarioPt['cliente.cancelar']]);
    }
  });

  test.each(['CADASTRO', 'EDICAO'] as const)('%s: não existe botão nem texto de apagar (RN-02-007)', (modo) => {
    const html = desenhar({ modo, parecidos: [yamada], arquivado: modo === 'EDICAO' });
    expect(() => semApagar(html)).not.toThrow();
    expect(() => semInternos(html)).not.toThrow();
  });

  test('gravando: o botão fica desabilitado e diz que está gravando', () => {
    const html = desenhar({ enviando: true });
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    expect(botoes(html)).toContain(dicionarioPt['cliente.gravando']);
  });

  test('edição de cliente arquivado diz, em texto, que ele está arquivado (RN-02-014, RG-011)', () => {
    expect(textoVisivel(desenhar({ modo: 'EDICAO', arquivado: true }))).toContain(
      dicionarioPt['cliente.arquivado.aviso'],
    );
    expect(textoVisivel(desenhar({ modo: 'EDICAO', arquivado: false }))).not.toContain(
      dicionarioPt['cliente.arquivado.aviso'],
    );
  });
});

describe('aviso de duplicata (RN-02-011): texto, e não bloqueio', () => {
  test('sem parecidos não há aviso', () => {
    const html = desenhar();
    expect(textoVisivel(html)).not.toContain(dicionarioPt['cliente.parecidos.titulo']);
    expect(html).not.toContain('role="status"');
  });

  test('com parecidos: o aviso aparece COMO TEXTO, com quem já existe', () => {
    const html = desenhar({ parecidos: [yamada, gustavo] });
    const aviso = /<div role="status"[^>]*>(.*?)<\/div>/s.exec(html)?.[1] ?? '';
    const texto = textoVisivel(aviso);
    expect(texto).toContain(dicionarioPt['cliente.parecidos.titulo']);
    expect(texto).toContain('山田太郎');
    expect(texto).toContain('ヤマダタロウ');
    expect(texto).toContain('090-1234-5678');
    expect(texto).toContain('Gustavo Silva');
    expect(texto).toContain(dicionarioPt['cliente.parecidos.pode-gravar']);
    expect(texto).not.toMatch(/null|undefined/);
  });

  test('o aviso não impede: o botão de gravar continua habilitado', () => {
    const html = desenhar({ parecidos: [yamada] });
    expect(html).toMatch(/<button[^>]*type="submit"/);
    expect(html).not.toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });

  test('o aviso não usa papel de alerta: não é erro, e não rouba o foco de quem digita', () => {
    const html = desenhar({ parecidos: [yamada] });
    expect(html).not.toContain('role="alert"');
  });

  test('parecidos cortados dizem que há outros', () => {
    expect(textoVisivel(desenhar({ parecidos: [yamada], parecidosCortados: true }))).toContain(
      dicionarioPt['cliente.parecidos.cortada'],
    );
  });

  test('na edição o aviso não aparece: o cliente seria parecido com ele mesmo', () => {
    expect(textoVisivel(desenhar({ modo: 'EDICAO', parecidos: [yamada] }))).not.toContain(
      dicionarioPt['cliente.parecidos.titulo'],
    );
  });

  test('o aviso não mostra identificador de quem já existe (RG-010)', () => {
    expect(() => semInternos(desenhar({ parecidos: [yamada, gustavo] }))).not.toThrow();
  });
});

describe('recusa da API vira texto, no campo certo', () => {
  test.each([
    ['CLI_NOME_OBRIGATORIO', 'nome'],
    ['CLI_NOME_SO_SEPARADOR', 'nome'],
    ['CLI_LEITURA_SO_KANA', 'leitura'],
    ['CLI_LEITURA_SO_SEPARADOR', 'leitura'],
    ['CLI_TELEFONE_SO_SEPARADOR', 'telefone'],
  ] as const)('%s: a mensagem aparece em texto, ligada ao campo %s', (codigo, culpado) => {
    const chave = chaveDoCodigo(codigo);
    const html = desenhar({ falha: { chave, campo: culpado } });
    expect(textoVisivel(html).split(dicionarioPt[chave])).toHaveLength(2);
    expect(html).not.toContain(codigo);
    const doCampo = campo(html, culpado);
    expect(doCampo).toContain('aria-invalid="true"');
    const descricao = /aria-describedby="([^"]+)"/.exec(doCampo)?.[1] ?? '';
    expect(descricao).toContain(`erro-${culpado}`);
    expect(html).toMatch(new RegExp(`<p[^>]*id="erro-${culpado}"[^>]*role="alert"`));
    // Só o campo culpado é marcado.
    for (const outro of ['nome', 'leitura', 'telefone', 'observacao'].filter((c) => c !== culpado)) {
      expect(campo(html, outro)).not.toContain('aria-invalid="true"');
    }
  });

  test('recusa sem campo — o 400 genérico — aparece no alto do formulário, em texto', () => {
    const chave = chaveDoCodigo('API_DADO_INVALIDO');
    const html = desenhar({ falha: { chave } });
    expect(textoVisivel(html)).toContain(dicionarioPt[chave]);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-invalid="true"');
  });

  test('falha com código para o suporte mostra o código, e o que foi digitado continua nos campos', () => {
    const html = desenhar({
      rascunho: { ...VAZIO, nome: 'Gustavo Silva' },
      falha: { chave: 'erro.indisponivel', correlacao: 'abc-12345-xyz' },
    });
    expect(textoVisivel(html)).toContain('abc-12345-xyz');
    expect(campo(html, 'nome')).toContain('value="Gustavo Silva"');
  });
});
