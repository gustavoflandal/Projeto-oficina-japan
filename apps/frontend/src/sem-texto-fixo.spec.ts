/**
 * RG-008: nenhuma string de interface fixa no código. Texto de tela mora no dicionário.
 *
 * O detector NEGA POR OMISSÃO. Ele não procura os lugares onde texto costuma aparecer; ele segue
 * tudo o que chega à marcação e acusa todo literal com letra, a não ser que seja:
 *
 * - uma chave do dicionário (`t('entrar.titulo')`);
 * - o valor de um atributo técnico, da lista abaixo — o que o usuário não lê nem ouve.
 *
 * "Chegar à marcação" é: o filho de um elemento, o valor de qualquer atributo que não seja
 * técnico — de elemento HTML ou de componente próprio (`<AvisoDePagina titulo="Texto">`) —, um
 * atributo espalhado, e o `metadata` da página. A expressão é seguida por inteiro: condição,
 * `&&`, `||`, `??`, concatenação, modelo de texto, argumento de chamada, lista, objeto, e também a
 * constante e a função do mesmo arquivo a que um nome se refere. Tipo de nó que o detector não
 * conhece é percorrido, e não ignorado.
 *
 * O que ele não segue, para saber o limite: nome que vem de outro arquivo, de parâmetro ou de
 * desestruturação. Texto fixo em outro módulo só é acusado se esse módulo for uma tela (.tsx).
 *
 * Também acusa a tela que toque em armazenamento do navegador: o token fica só na memória.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from './i18n/dicionario-pt';

const RAIZ = new URL('.', import.meta.url).pathname;

/**
 * Atributos cujo valor o usuário não lê nem ouve. Atributo fora desta lista com literal que tenha
 * letra é acusado — inclusive propriedade de componente próprio. Acrescentar um nome aqui pede
 * a certeza de que o valor nunca vira texto de tela.
 */
const ATRIBUTOS_TECNICOS = new Set([
  // identidade, estilo e ligação entre elementos
  'className',
  'id',
  'key',
  'ref',
  'name',
  'htmlFor',
  'form',
  'style',
  'slot',
  // comportamento de campo e de formulário
  'type',
  'inputMode',
  'autoComplete',
  'autoCapitalize',
  'autoCorrect',
  'enterKeyHint',
  'method',
  'action',
  'encType',
  'accept',
  'pattern',
  'wrap',
  // navegação e carga de recurso
  'href',
  'rel',
  'target',
  'src',
  'srcSet',
  'sizes',
  'loading',
  'decoding',
  'crossOrigin',
  'integrity',
  'referrerPolicy',
  'prefetch',
  'as',
  // documento
  'lang',
  'dir',
  'charSet',
  'httpEquiv',
  // desenho vetorial
  'xmlns',
  'viewBox',
  'fill',
  'stroke',
  'strokeLinecap',
  'strokeLinejoin',
  'd',
  'points',
  // acessibilidade que não é texto: papel, estado e referência a outro elemento
  'role',
  'aria-live',
  'aria-atomic',
  'aria-busy',
  'aria-hidden',
  'aria-current',
  'aria-invalid',
  'aria-expanded',
  'aria-selected',
  'aria-checked',
  'aria-pressed',
  'aria-haspopup',
  'aria-modal',
  'aria-describedby',
  'aria-labelledby',
  'aria-controls',
]);

/** `data-*` é dado para script; `onAlgo` e `aoAlgo` são funções chamadas, não texto. */
const atributoTecnico = (nome: string): boolean =>
  ATRIBUTOS_TECNICOS.has(nome) || nome.startsWith('data-') || /^(on|ao)[A-Z]/.test(nome);

function arquivos(pasta: string, termina: (nome: string) => boolean): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivos(caminho, termina);
    return termina(item.name) ? [caminho] : [];
  });
}

const temLetra = (texto: string): boolean => /\p{L}/u.test(texto);

/** Operadores cujo resultado é verdadeiro ou falso: o literal comparado não vai para a tela. */
const COMPARACOES = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.InstanceOfKeyword,
  ts.SyntaxKind.InKeyword,
]);

type Funcao = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

const ehFuncao = (no: ts.Node): no is Funcao =>
  ts.isFunctionDeclaration(no) || ts.isFunctionExpression(no) || ts.isArrowFunction(no);

function textosFixosDe(
  nome: string,
  fonte: string,
  chaves: ReadonlySet<string> = new Set(Object.keys(dicionarioPt)),
): string[] {
  const arvore = ts.createSourceFile(nome, fonte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const achados = new Map<number, string>();
  const acusar = (no: ts.Node, texto: string): void => {
    const { line } = arvore.getLineAndCharacterOfPosition(no.getStart());
    achados.set(no.getStart(), `${nome}:${line + 1} "${texto.trim()}"`);
  };
  const acusarSeForTexto = (no: ts.Node, texto: string): void => {
    if (temLetra(texto) && !chaves.has(texto)) acusar(no, texto);
  };

  /** O que cada nome do arquivo vale: `const X = ...` e `function x() {}`. */
  const declaracoes = new Map<string, ts.Node[]>();
  const declarar = (nomeDeclarado: string, valor: ts.Node): void => {
    declaracoes.set(nomeDeclarado, [...(declaracoes.get(nomeDeclarado) ?? []), valor]);
  };
  const indexar = (no: ts.Node): void => {
    if (ts.isVariableDeclaration(no) && ts.isIdentifier(no.name) && no.initializer !== undefined) {
      declarar(no.name.text, no.initializer);
    }
    if (ts.isFunctionDeclaration(no) && no.name !== undefined) declarar(no.name.text, no);
    ts.forEachChild(no, indexar);
  };
  indexar(arvore);

  const seguidos = new Set<ts.Node>();

  /** O que uma função devolve: o corpo de uma seta sem chaves, ou cada `return`. */
  const seguirRetornos = (funcao: Funcao): void => {
    if (funcao.body === undefined) return;
    if (!ts.isBlock(funcao.body)) return seguir(funcao.body);
    const procurar = (no: ts.Node): void => {
      if (ehFuncao(no)) return;
      if (ts.isReturnStatement(no) && no.expression !== undefined) seguir(no.expression);
      ts.forEachChild(no, procurar);
    };
    procurar(funcao.body);
  };

  /** Segue uma expressão que chega à marcação e acusa todo literal com letra no caminho. */
  function seguir(no: ts.Node | undefined): void {
    if (no === undefined || seguidos.has(no)) return;
    seguidos.add(no);
    if (ts.isStringLiteralLike(no)) return acusarSeForTexto(no, no.text);
    if (ts.isTemplateExpression(no)) {
      const fixo = no.head.text + no.templateSpans.map((trecho) => trecho.literal.text).join('');
      if (temLetra(fixo)) acusar(no, no.getText());
      for (const trecho of no.templateSpans) seguir(trecho.expression);
      return;
    }
    // Marcação dentro da expressão é conferida pela visita, com as regras de atributo.
    if (ts.isJsxElement(no) || ts.isJsxSelfClosingElement(no) || ts.isJsxFragment(no)) return;
    if (ts.isJsxExpression(no)) return seguir(no.expression);
    if (ts.isConditionalExpression(no)) {
      seguir(no.whenTrue);
      return seguir(no.whenFalse);
    }
    if (ts.isBinaryExpression(no)) {
      const operador = no.operatorToken.kind;
      if (COMPARACOES.has(operador)) return;
      // Em `a && b` quem aparece é `b`; `a` só decide. Nos demais, os dois lados podem aparecer.
      if (operador !== ts.SyntaxKind.AmpersandAmpersandToken) seguir(no.left);
      return seguir(no.right);
    }
    if (ts.isPrefixUnaryExpression(no) && no.operator === ts.SyntaxKind.ExclamationToken) return;
    if (ts.isTypeOfExpression(no)) return;
    if (ts.isIdentifier(no)) {
      for (const valor of declaracoes.get(no.text) ?? []) {
        if (ehFuncao(valor)) continue; // função citada, não chamada: nada dela aparece aqui
        seguir(valor);
      }
      return;
    }
    if (ts.isCallExpression(no)) {
      if (ts.isIdentifier(no.expression)) {
        for (const valor of declaracoes.get(no.expression.text) ?? []) {
          if (ehFuncao(valor)) seguirRetornos(valor);
        }
      } else {
        seguir(no.expression);
      }
      for (const argumento of no.arguments) seguir(argumento);
      return;
    }
    if (ehFuncao(no)) return seguirRetornos(no);
    if (ts.isPropertyAccessExpression(no)) return seguir(no.expression);
    // Em `MAPA[chave]` o que aparece é um valor do mapa; o índice só escolhe qual.
    if (ts.isElementAccessExpression(no)) return seguir(no.expression);
    if (ts.isObjectLiteralExpression(no)) {
      for (const propriedade of no.properties) {
        if (ts.isPropertyAssignment(propriedade)) seguir(propriedade.initializer);
        else if (ts.isShorthandPropertyAssignment(propriedade)) seguir(propriedade.name);
        else if (ts.isSpreadAssignment(propriedade)) seguir(propriedade.expression);
        else if (ts.isMethodDeclaration(propriedade)) continue;
        else ts.forEachChild(propriedade, seguir);
      }
      return;
    }
    // `x as T`, `x satisfies T`, `<T>x`: o tipo não aparece na tela, a expressão sim.
    if (ts.isAsExpression(no) || ts.isSatisfiesExpression(no) || ts.isTypeAssertionExpression(no)) {
      return seguir(no.expression);
    }
    if (ts.isTypeNode(no)) return;
    // Nó que o detector não conhece: percorre. Negar por omissão.
    ts.forEachChild(no, seguir);
  }

  const visitar = (no: ts.Node): void => {
    if (ts.isJsxText(no) && temLetra(no.text)) acusar(no, no.text);
    if (ts.isJsxExpression(no) && !ts.isJsxAttribute(no.parent)) seguir(no.expression);
    if (ts.isJsxAttribute(no) && !atributoTecnico(no.name.getText())) seguir(no.initializer);
    if (ts.isJsxSpreadAttribute(no)) seguir(no.expression);
    // O título da aba e a descrição da página são texto de tela fora da marcação.
    if (
      ts.isVariableDeclaration(no) &&
      ts.isIdentifier(no.name) &&
      no.name.text === 'metadata' &&
      ts.isVariableStatement(no.parent.parent) &&
      no.parent.parent.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true
    ) {
      seguir(no.initializer);
    }
    ts.forEachChild(no, visitar);
  };
  visitar(arvore);
  return [...achados.entries()].sort(([a], [b]) => a - b).map(([, achado]) => achado);
}

describe('o detector de texto fixo enxerga o que precisa', () => {
  const CHAVES = new Set(['entrar.titulo', 'entrar.erro.preencher', 'entrar.erro.recusada']);
  const acusados = (fonte: string): string[] => textosFixosDe('ensaio.tsx', fonte, CHAVES);

  test.each([
    ['texto solto na marcação', '<p>Entrar</p>'],
    ['letra japonesa solta', '<p>あいう</p>'],
    ['literal entre chaves', "<p>{'Entrar'}</p>"],
    ['literal em condição', "<p>{ok ? 'Entrou' : t('entrar.titulo')}</p>"],
    ['literal no outro ramo da condição', "<p>{ok ? t('entrar.titulo') : 'Saiu'}</p>"],
    ['modelo de texto', '<p>{`Olá ${nome}`}</p>'],
    ['modelo de texto sem variável', '<p>{`Entrar`}</p>'],
    ['placeholder', '<input placeholder="Seu email" />'],
    ['aria-label', '<button aria-label="Fechar" />'],
    ['title entre chaves', "<a title={'Ajuda'} />"],
    ['value', '<input type="submit" value="Enviar" />'],
    ['defaultValue', '<input defaultValue="Oficina" />'],
    ['conteúdo de meta', '<meta name="description" content="Gestão da oficina" />'],
    // O que o detector antigo não via:
    ['propriedade de componente próprio', '<AvisoDePagina titulo="Página não encontrada" />'],
    ['propriedade de componente próprio, entre chaves', "<Botao rotulo={'Salvar'} />"],
    ['propriedade com nome qualquer', '<Cartao qualquerCoisa="Texto" />'],
    ['literal depois de &&', "<p>{falhou && 'Algo deu errado'}</p>"],
    ['literal depois de ||', "<p>{nome || 'Sem nome'}</p>"],
    ['literal depois de ??', "<p>{nome ?? 'Sem nome'}</p>"],
    ['concatenação', "<p>{'Olá, ' + nome}</p>"],
    ['literal entre parênteses e com tipo', "<p>{('Entrar' as string)}</p>"],
    ['literal como argumento de chamada', "<p>{rotulo('Salvar')}</p>"],
    ['lista de literais', "<p>{[nome, 'cliente'].join(' ')}</p>"],
    ['atributo espalhado', "<input {...{ placeholder: 'Seu email' }} />"],
    ['chave que não existe no dicionário', "<p>{t('entrar.nao-existe')}</p>"],
    ['condição em atributo', "<input placeholder={curto ? 'Email' : t('entrar.titulo')} />"],
    ['&& em propriedade de componente', "<Aviso titulo={falhou && 'Falhou'} />"],
  ])('acusa %s', (_nome, marcacao) => {
    expect(acusados(`const x = ${marcacao};`)).toHaveLength(1);
  });

  test.each([
    ['constante fora da marcação', "const TITULO = 'Entrar'; const x = <h1>{TITULO}</h1>;"],
    ['constante em atributo', "const DICA = 'Seu email'; const x = <input placeholder={DICA} />;"],
    [
      'constante em propriedade de componente próprio',
      "const T = 'Página não encontrada'; const x = <AvisoDePagina titulo={T} />;",
    ],
    [
      'mapa de textos fora da marcação',
      "const AVISOS = { RECUSADA: 'Email ou senha incorretos' }; const x = <p>{AVISOS[s]}</p>;",
    ],
    [
      'constante que passa por outra constante',
      "const A = 'Entrar'; const B = A; const x = <p>{B}</p>;",
    ],
    [
      'função do arquivo que devolve literal',
      "function rotulo() { return 'Salvar'; } const x = <p>{rotulo()}</p>;",
    ],
    [
      'seta do arquivo que devolve literal',
      "const rotulo = (ok: boolean) => (ok ? 'Sim' : t('entrar.titulo')); const x = <p>{rotulo(a)}</p>;",
    ],
    ['título da aba em metadata', "export const metadata = { title: 'Gestão da oficina' };"],
    [
      'descrição em metadata, por constante',
      "const D = 'Sistema para oficinas'; export const metadata = { description: D };",
    ],
    [
      'literal em marcação guardada numa constante',
      'const aviso = <p>Algo deu errado</p>; const x = <div>{aviso}</div>;',
    ],
  ])('acusa %s', (_nome, fonte) => {
    expect(acusados(fonte)).toHaveLength(1);
  });

  test('acusa cada literal, e diz a linha de cada um', () => {
    const fonte = [
      "const TITULO = 'Entrar';",
      'const x = (',
      '  <Aviso titulo={TITULO}>',
      "    {falhou && 'Falhou'}",
      '  </Aviso>',
      ');',
    ].join('\n');
    expect(acusados(fonte)).toEqual(['ensaio.tsx:1 "Entrar"', 'ensaio.tsx:4 "Falhou"']);
  });

  test.each([
    ['texto vindo do dicionário', "<p>{t('entrar.titulo')}</p>"],
    ['chave escolhida por condição', "<p>{t(ok ? 'entrar.titulo' : 'entrar.erro.recusada')}</p>"],
    ['atributo técnico', '<input type="email" autoComplete="username" className="mt-2" />'],
    ['papel de acessibilidade', '<p role="alert">{t(chave)}</p>'],
    [
      'estado de acessibilidade',
      '<p aria-live="polite" aria-hidden="true" aria-describedby="dica" />',
    ],
    ['dado para script', '<p data-estado="aberto" />'],
    ['pontuação e espaço', "<p> {a} · {b} {' '} {'—'} </p>"],
    ['número e símbolo', '<p>{`${valor} / ${total}`}</p>'],
    ['comparação que decide o que mostrar', "<p>{s === 'ENTROU' ? t('entrar.titulo') : null}</p>"],
    ['comparação antes de &&', "<p>{s !== 'PARADA' && t('entrar.titulo')}</p>"],
    ['comparação em atributo', "<button disabled={s === 'ENVIANDO'} />"],
    ['função chamada pelo elemento', '<form onSubmit={(e) => enviar(e, "ENVIANDO")} />'],
    ['função chamada pelo componente próprio', "<Tela aoEnviar={() => definir('ENVIANDO')} />"],
    ['propriedade que só repassa o que recebeu', '<Aviso titulo={titulo}>{children}</Aviso>'],
    ['propriedade com texto do dicionário', "<Aviso titulo={t('entrar.titulo')} />"],
    ['propriedade numérica e booleana', '<input maxLength={200} spellCheck={false} noValidate />'],
    ['destino de navegação', '<Link href="/entrar" prefetch={false} />'],
  ])('não acusa %s', (_nome, marcacao) => {
    expect(acusados(`const x = ${marcacao};`)).toEqual([]);
  });

  test.each([
    [
      'classes guardadas em constante',
      "const CAMPO = 'mt-2 block w-full'; const x = <input className={CAMPO} />;",
    ],
    [
      'mapa de chaves do dicionário',
      "const AVISO = { A: 'entrar.erro.preencher', B: 'entrar.erro.recusada' } as const; const x = <p>{t(AVISO[s])}</p>;",
    ],
    [
      'lista de situações que não chega à marcação',
      "export const SITUACOES = ['PARADA', 'ENVIANDO'] as const; const x = <p>{t('entrar.titulo')}</p>;",
    ],
    [
      'estado comparado fora da marcação',
      "const enviando = s === 'ENVIANDO'; const x = <button disabled={enviando}>{t(enviando ? 'entrar.titulo' : 'entrar.erro.recusada')}</button>;",
    ],
    ['metadata com texto do dicionário', "export const metadata = { title: t('entrar.titulo') };"],
    [
      'diretiva e importação',
      "'use client';\nimport { t } from '../i18n/textos';\nconst x = <p>{t('entrar.titulo')}</p>;",
    ],
    [
      'função do arquivo citada como manipulador, não chamada',
      "function enviar() { return 'ENVIANDO'; } const x = <Tela valor={enviar} />;",
    ],
  ])('não acusa %s', (_nome, fonte) => {
    expect(acusados(fonte)).toEqual([]);
  });

  test('a lista de atributos técnicos não tem atributo que o usuário lê ou ouve', () => {
    const lidos = [
      'placeholder',
      'title',
      'alt',
      'label',
      'content',
      'value',
      'defaultValue',
      'children',
      'aria-label',
      'aria-description',
      'aria-placeholder',
      'aria-valuetext',
      'aria-roledescription',
      'summary',
      'titulo',
      'rotulo',
      'texto',
      'mensagem',
    ];
    expect(lidos.filter(atributoTecnico)).toEqual([]);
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
