/**
 * Prontidão: o processo só está pronto se o banco responde dentro do tempo limite.
 */
import { performance } from 'node:perf_hooks';
import type { Componente, Verificador } from './verificadores';

export type SituacaoComponente = 'DISPONIVEL' | 'INDISPONIVEL';

export interface EstadoComponente {
  situacao: SituacaoComponente;
  tempoMs: number;
  motivo?: string;
}

export interface RelatorioDeProntidao {
  situacao: 'PRONTO' | 'INDISPONIVEL';
  componentes: Record<Componente, EstadoComponente>;
}

export const VERIFICADORES = Symbol('VERIFICADORES');

const TAMANHO_MAXIMO_MOTIVO = 200;

export class SaudeService {
  constructor(
    private readonly verificadores: readonly Verificador[],
    private readonly tempoLimiteMs: number,
  ) {
    if (verificadores.length === 0) {
      throw new Error('SaudeService exige ao menos um verificador');
    }
  }

  async prontidao(): Promise<RelatorioDeProntidao> {
    const estados = await Promise.all(this.verificadores.map((v) => this.medir(v)));
    const componentes = {} as Record<Componente, EstadoComponente>;
    this.verificadores.forEach((verificador, indice) => {
      componentes[verificador.componente] = estados[indice];
    });
    const pronto = estados.every((estado) => estado.situacao === 'DISPONIVEL');
    return { situacao: pronto ? 'PRONTO' : 'INDISPONIVEL', componentes };
  }

  private async medir(verificador: Verificador): Promise<EstadoComponente> {
    const controle = new AbortController();
    const inicio = performance.now();
    let temporizador: NodeJS.Timeout | undefined;
    const limite = new Promise<never>((_, rejeitar) => {
      temporizador = setTimeout(() => {
        controle.abort();
        rejeitar(new Error(`tempo limite de ${this.tempoLimiteMs} ms`));
      }, this.tempoLimiteMs);
    });
    try {
      await Promise.race([verificador.verificar(controle.signal), limite]);
      return { situacao: 'DISPONIVEL', tempoMs: decorrido(inicio) };
    } catch (erro) {
      return { situacao: 'INDISPONIVEL', tempoMs: decorrido(inicio), motivo: motivoDe(erro) };
    } finally {
      clearTimeout(temporizador);
    }
  }
}

function decorrido(inicio: number): number {
  return Math.round(performance.now() - inicio);
}

function motivoDe(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message || erro.name : String(erro);
  const semCredencial = texto.replace(/\/\/[^@/\s]+@/g, '//***@');
  return semCredencial.slice(0, TAMANHO_MAXIMO_MOTIVO);
}
