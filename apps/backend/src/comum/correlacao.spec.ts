import { correlacaoAtual, executarComCorrelacao, resolverCorrelacao } from './correlacao';

describe('Correlação', () => {
  it('mantém a correlação recebida quando o formato é seguro', () => {
    expect(resolverCorrelacao('6f1c2a9e')).toBe('6f1c2a9e');
  });

  it.each([
    ['ausente', undefined],
    ['curta demais', 'abc'],
    ['com caracteres de injeção', '6f1c2a9e\nX-Admin: 1'],
    ['repetida em lista', ['6f1c2a9e', 'outro123']],
  ])('gera uma nova quando a recebida está %s', (_caso, recebida) => {
    const gerada = resolverCorrelacao(recebida);
    expect(gerada).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('expõe a correlação só dentro do contexto da requisição', () => {
    expect(correlacaoAtual()).toBeUndefined();
    const dentro = executarComCorrelacao('abcdef12', () => correlacaoAtual());
    expect(dentro).toBe('abcdef12');
    expect(correlacaoAtual()).toBeUndefined();
  });
});
