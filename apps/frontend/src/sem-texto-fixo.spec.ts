/**
 * RG-008: nenhuma string de interface fixa no código. Lê toda tela e acusa texto escrito direto
 * na marcação ou em atributo que o usuário lê ou ouve. Texto de tela mora no dicionário.
 *
 * Também acusa a tela que toque em armazenamento do navegador: o token fica só na memória.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

const RAIZ = new URL('.', import.meta.url).pathname;
const ATRIBUTOS_LIDOS = ['placeholder', 'title', 'alt', 'label', 'content', 'value'];

function arquivos(pasta: string, termina: (nome: string) => boolean): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivos(caminho, termina);
    return termina(item.name) ? [caminho] : [];
  });
}

const temLetra = (texto: string): boolean => /\p{L}/u.test(texto);

function textosFixosDe(nome: string, fonte: string): string[] {
  const arvore = ts.createSourceFile(nome, fonte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const achados: string[] = [];
  const acusar = (no: ts.Node, texto: string): void => {
    const { line } = arvore.getLineAndCharacterOfPosition(no.getStart());
    achados.push(`${nome}:${line + 1} "${texto.trim()}"`);
  };
  const literal = (no: ts.Node | undefined): string | null => {
    if (no === undefined) return null;
    if (ts.isStringLiteralLike(no)) return no.text;
    if (ts.isJsxExpression(no)) return literal(no.expression);
    if (ts.isTemplateExpression(no)) return no.getText();
    if (ts.isConditionalExpression(no)) return literal(no.whenTrue) ?? literal(no.whenFalse);
    return null;
  };
  const visitar = (no: ts.Node): void => {
    if (ts.isJsxText(no) && temLetra(no.text)) acusar(no, no.text);
    if (ts.isJsxExpression(no) && !ts.isJsxAttribute(no.parent)) {
      const texto = literal(no.expression);
      if (texto !== null && temLetra(texto)) acusar(no, texto);
    }
    if (ts.isJsxAttribute(no)) {
      const atributo = no.name.getText();
      if (ATRIBUTOS_LIDOS.includes(atributo) || atributo.startsWith('aria-')) {
        const texto = literal(no.initializer);
        if (texto !== null && temLetra(texto)) acusar(no, texto);
      }
    }
    ts.forEachChild(no, visitar);
  };
  visitar(arvore);
  return achados;
}

describe('o detector de texto fixo enxerga o que precisa', () => {
  test.each([
    ['texto solto na marcação', '<p>Entrar</p>'],
    ['letra japonesa solta', '<p>あいう</p>'],
    ['literal entre chaves', "<p>{'Entrar'}</p>"],
    ['literal em condição', "<p>{ok ? 'Entrou' : t('x')}</p>"],
    ['modelo de texto', '<p>{`Olá ${nome}`}</p>'],
    ['placeholder', '<input placeholder="Seu email" />'],
    ['aria-label', '<button aria-label="Fechar" />'],
    ['title entre chaves', "<a title={'Ajuda'} />"],
  ])('acusa %s', (_nome, marcacao) => {
    expect(textosFixosDe('ensaio.tsx', `const x = ${marcacao};`)).toHaveLength(1);
  });

  test.each([
    ['texto vindo do dicionário', "<p>{t('entrar.titulo')}</p>"],
    ['atributo técnico', '<input type="email" autoComplete="username" className="mt-2" />'],
    ['papel de acessibilidade', '<p role="alert">{t(chave)}</p>'],
    ['pontuação e espaço', '<p> {a} · {b} </p>'],
  ])('não acusa %s', (_nome, marcacao) => {
    expect(textosFixosDe('ensaio.tsx', `const x = ${marcacao};`)).toEqual([]);
  });
});

describe('as telas', () => {
  const telas = arquivos(RAIZ, (nome) => nome.endsWith('.tsx') && !nome.endsWith('.spec.tsx'));

  test('existem telas para conferir', () => {
    expect(telas.length).toBeGreaterThan(0);
  });

  test('nenhuma tem texto de interface fixo (RG-008)', () => {
    const achados = telas.flatMap((caminho) =>
      textosFixosDe(relative(RAIZ, caminho), readFileSync(caminho, 'utf8')),
    );
    expect(achados).toEqual([]);
  });

  test('nenhum arquivo de produção toca em armazenamento do navegador nem imprime por ele', () => {
    const producao = arquivos(RAIZ, (nome) => /\.tsx?$/.test(nome) && !/\.spec\.tsx?$/.test(nome));
    const proibido =
      /\b(localStorage|sessionStorage|indexedDB)\b|document\s*\.\s*cookie|window\s*\.\s*print|\bprint\s*\(/;
    const achados = producao.filter((caminho) => {
      // Comentário pode citar o nome para dizer que não usa; código, não.
      const semComentario = readFileSync(caminho, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      return proibido.test(semComentario);
    });
    expect(achados.map((caminho) => relative(RAIZ, caminho))).toEqual([]);
  });
});
