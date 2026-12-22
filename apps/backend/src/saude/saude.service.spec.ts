import { SaudeService } from './saude.service';
import { VerificadorBanco, type Verificador } from './verificadores';

function banco(comportamento: () => Promise<void>): Verificador {
  return { componente: 'banco', verificar: comportamento };
}

describe('Prontidão', () => {
  it('está pronta quando a sondagem do banco resolve', async () => {
    const saude = new SaudeService([banco(() => Promise.resolve())], 500);
    const relatorio = await saude.prontidao();
    expect(relatorio.situacao).toBe('PRONTO');
    expect(relatorio.componentes.banco.situacao).toBe('DISPONIVEL');
    expect(relatorio.componentes.banco.motivo).toBeUndefined();
  });

  it('fica indisponível quando a sondagem do banco rejeita', async () => {
    const saude = new SaudeService([banco(() => Promise.reject(new Error('recusada')))], 500);
    const relatorio = await saude.prontidao();
    expect(relatorio.situacao).toBe('INDISPONIVEL');
    expect(relatorio.componentes.banco).toMatchObject({
      situacao: 'INDISPONIVEL',
      motivo: 'recusada',
    });
  });

  it('considera indisponível o componente que passa do tempo limite e aborta a chamada', async () => {
    let abortado = false;
    const saude = new SaudeService(
      [
        {
          componente: 'banco',
          verificar: (sinal) =>
            new Promise(() => sinal.addEventListener('abort', () => (abortado = true))),
        },
      ],
      100,
    );
    const relatorio = await saude.prontidao();
    expect(relatorio.componentes.banco).toMatchObject({
      situacao: 'INDISPONIVEL',
      motivo: 'tempo limite de 100 ms',
    });
    expect(abortado).toBe(true);
  });

  it('nunca expõe credencial no motivo', async () => {
    const saude = new SaudeService(
      [
        banco(() =>
          Promise.reject(new Error('falha em postgres://oficina_app:segredo@banco:5432/oficina')),
        ),
      ],
      500,
    );
    const { componentes } = await saude.prontidao();
    expect(componentes.banco.motivo).toBe('falha em postgres://***@banco:5432/oficina');
  });

  it('não aceita subir sem verificadores', () => {
    expect(() => new SaudeService([], 500)).toThrow('ao menos um verificador');
  });

  it('o verificador do banco recusa resposta inesperada da sondagem', async () => {
    const pool = { query: () => Promise.resolve({ rows: [] }) };
    await expect(new VerificadorBanco(pool as never).verificar()).rejects.toThrow('inesperada');
  });
});
