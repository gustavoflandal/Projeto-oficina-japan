import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { dicionarioPt, type ChaveDeTexto } from '../i18n/dicionario-pt';
import { IDIOMAS } from '../i18n/idioma';
import { textosEm } from '../i18n/textos';
import { CHAVE_DE_CODIGO_DESCONHECIDO, chaveDoCodigo, CODIGOS_COM_TEXTO } from './texto-do-codigo';

/** Os que o plano da CAD-1 nomeia para a Task 7, um a um. */
const EXIGIDOS = [
  'CLI_NOME_OBRIGATORIO',
  'CLI_NOME_SO_SEPARADOR',
  'CLI_TELEFONE_SO_SEPARADOR',
  'CLI_NAO_ENCONTRADO',
  'API_DADO_INVALIDO',
  'SEG_SEM_PERMISSAO',
  'SEG_PAPEL_INVALIDO',
  'SEG_NAO_AUTENTICADO',
] as const;

function arquivosDe(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivosDe(caminho);
    return /\.ts$/.test(item.name) && !/\.spec\.ts$/.test(item.name) ? [caminho] : [];
  });
}

/**
 * Os prefixos varridos. `MMO` (marcas e modelos) entrou ANTES de o módulo ter tela, de propósito:
 * é esta rede que acusa o código que a Task 7 ou a 8 da CAD-2A deixar sem texto (RG-008).
 */
const PREFIXOS = ['SEG', 'CLI', 'VEI', 'MMO', 'API'] as const;
const CODIGO_ENTRE_ASPAS = new RegExp(`'((?:${PREFIXOS.join('|')})_[A-Z0-9_]+)'`, 'g');

/** Os de marcas e modelos que o backend emite hoje, um a um: a varredura tem de achar todos. */
const DE_MARCAS_E_MODELOS = [
  'MMO_MARCA_OBRIGATORIA',
  'MMO_MODELO_OBRIGATORIO',
  'MMO_NOME_OBRIGATORIO',
  'MMO_NOME_SO_SEPARADOR',
  'MMO_NAO_ENCONTRADO',
  'MMO_NOME_REPETIDO',
  'MMO_NOME_DE_ARQUIVADO',
  'MMO_LINHA_ARQUIVADA',
  'MMO_NOME_ANTIGO_NA_BASE',
  'MMO_NOME_NOVO_NA_BASE',
] as const;

/** Todo código que o backend escreve entre aspas, dos prefixos varridos. */
function codigosDoBackend(): string[] {
  const raiz = new URL('../../../backend/src', import.meta.url).pathname;
  const achados = new Set<string>();
  for (const arquivo of arquivosDe(raiz)) {
    for (const achado of readFileSync(arquivo, 'utf8').matchAll(CODIGO_ENTRE_ASPAS)) {
      achados.add(achado[1]!);
    }
  }
  return [...achados].sort();
}

describe('código de erro da API vira texto, nunca código cru na tela (RG-008, RG-010)', () => {
  test.each(EXIGIDOS)('%s tem texto próprio, diferente do genérico', (codigo) => {
    expect(CODIGOS_COM_TEXTO).toContain(codigo);
    expect(chaveDoCodigo(codigo)).not.toBe(CHAVE_DE_CODIGO_DESCONHECIDO);
  });

  test('todo código que o backend emite hoje — segurança, cliente, veículo, marcas e modelos e os genéricos — tem texto próprio', () => {
    const doBackend = codigosDoBackend();
    // A procura não é vazia: se o backend mudar de lugar, este teste não passa por não achar nada.
    expect(doBackend).toEqual(expect.arrayContaining([...EXIGIDOS]));
    expect(doBackend.length).toBeGreaterThanOrEqual(20);
    expect(doBackend.filter((codigo) => !CODIGOS_COM_TEXTO.includes(codigo))).toEqual([]);
  });

  test('a varredura alcança a família de marcas e modelos: acha os dez códigos de hoje, e cada um tem texto próprio, diferente do genérico', () => {
    const achados = codigosDoBackend().filter((codigo) => codigo.startsWith('MMO_'));
    // Igualdade, e não "contém": código novo do módulo cai aqui até ganhar texto e entrar na lista.
    expect(achados).toEqual([...DE_MARCAS_E_MODELOS].sort());
    for (const codigo of DE_MARCAS_E_MODELOS) {
      expect(CODIGOS_COM_TEXTO, codigo).toContain(codigo);
      expect(chaveDoCodigo(codigo), codigo).not.toBe(CHAVE_DE_CODIGO_DESCONHECIDO);
    }
  });

  test('dois códigos de marcas e modelos não dividem o mesmo texto', () => {
    const chaves = DE_MARCAS_E_MODELOS.map(chaveDoCodigo);
    expect(new Set(chaves).size).toBe(DE_MARCAS_E_MODELOS.length);
  });

  test.each(IDIOMAS)(
    'em %s, todo código tem texto no dicionário do idioma, e o texto não é o código',
    (idioma) => {
      const textos = textosEm(idioma);
      for (const codigo of CODIGOS_COM_TEXTO) {
        const texto = textos(chaveDoCodigo(codigo));
        expect(texto.trim(), codigo).not.toBe('');
        expect(texto, codigo).not.toContain(codigo);
        expect(texto, codigo).not.toMatch(/[A-Z]{2,4}_[A-Z0-9_]{3,}/);
      }
    },
  );

  test('dois códigos de regra diferente não dividem o mesmo texto de cliente', () => {
    const deCliente = CODIGOS_COM_TEXTO.filter((codigo) => codigo.startsWith('CLI_'));
    const chaves = deCliente.map(chaveDoCodigo);
    expect(new Set(chaves).size).toBe(deCliente.length);
  });

  test('a tabela não guarda código que o backend não emite mais', () => {
    const doBackend = codigosDoBackend();
    expect(CODIGOS_COM_TEXTO.filter((codigo) => !doBackend.includes(codigo))).toEqual([]);
  });

  describe('o cadastro de CLIENTE não fala em leitura nem em kana (ADR-0022)', () => {
    // Só as chaves de cliente. O ADR-0022 tirou a leitura em kana do cadastro de cliente e
    // manteve, na mesma decisão, o que é do país: a placa japonesa tem kana no meio por lei, e o
    // texto de ajuda dela pode e deve dizer "kana". Proibir a palavra no dicionário inteiro
    // reprovaria o veículo em nome de uma decisão que o preserva.
    const DE_CLIENTE = /^(?:cliente|clientes|erro\.cliente)\./;
    const PROIBIDO_NO_TEXTO = /leitura|kana|hiragana|katakana|kanji/i;
    const PROIBIDO_NA_CHAVE = /leitura|kana/i;
    const ofensas = (dicionario: Readonly<Record<string, string>>): string[] =>
      Object.entries(dicionario)
        .filter(([chave]) => DE_CLIENTE.test(chave))
        .filter(([chave, texto]) => PROIBIDO_NA_CHAVE.test(chave) || PROIBIDO_NO_TEXTO.test(texto))
        .map(([chave]) => chave);

    test('nenhuma chave de cliente, e nenhum texto delas, fala em leitura ou em kana', () => {
      const deCliente = Object.keys(dicionarioPt).filter((chave) => DE_CLIENTE.test(chave));
      // A procura não é vazia: as chaves de cliente existem e foram olhadas.
      expect(deCliente.length).toBeGreaterThan(20);
      expect(deCliente).toEqual(
        expect.arrayContaining([
          'cliente.nome',
          'clientes.titulo',
          'erro.cliente.nome-obrigatorio',
        ]),
      );
      expect(ofensas(dicionarioPt)).toEqual([]);
    });

    test('a regra morde no cliente: chave ou texto que traga a leitura de volta é acusado', () => {
      expect(
        ofensas({
          'cliente.leitura': 'Leitura',
          'cliente.nome.ajuda': 'Escreva em kana',
          'erro.cliente.so-katakana': 'Só letras',
          'clientes.busca.rotulo': 'Procurar por nome, leitura ou telefone',
          'cliente.telefone': 'Telefone',
        }),
      ).toEqual([
        'cliente.leitura',
        'cliente.nome.ajuda',
        'erro.cliente.so-katakana',
        'clientes.busca.rotulo',
      ]);
    });

    test('e NÃO alcança o veículo: a placa tem kana no meio por lei, e o texto dela pode dizer isso', () => {
      expect(
        ofensas({
          'veiculo.placa.ajuda': 'Como está na chapa: região, classificação, kana e número.',
          'erro.veiculo.placa-sem-kana': 'A placa japonesa tem um kana antes do número.',
          'veiculos.titulo': 'Veículos',
        }),
      ).toEqual([]);
    });
  });

  test.each([
    'VEI_CODIGO_QUE_NAO_EXISTE',
    'CLI_LEITURA_SO_KANA',
    'QUALQUER_COISA',
    '',
    'cli_nome_obrigatorio',
    'toString',
    '__proto__',
    'constructor',
  ])('código desconhecido "%s" cai no texto genérico, que existe e não mostra código', (codigo) => {
    const chave: ChaveDeTexto = chaveDoCodigo(codigo);
    expect(chave).toBe(CHAVE_DE_CODIGO_DESCONHECIDO);
    expect(dicionarioPt[chave]).not.toContain(codigo === '' ? '\u0000' : codigo);
  });
});
