'use client';

/**
 * A entrada, quando é a página de entrada: aceita, leva à lista de clientes. A tela Início de
 * `telas-e-navegacao.md` depende do DOC-05 e do DOC-06; enquanto ela não existir, a entrada leva
 * aos clientes (DOC-02 §6).
 *
 * Carga inteira da página, e não troca de rota: a tela de clientes abre a sessão do zero —
 * renova, lê o idioma e o papel — do mesmo jeito que numa aba recarregada. Um caminho só.
 */
import type { ReactElement } from 'react';
import { TELA_DE_CLIENTES } from '../navegacao';
import { FormularioDeEntrada } from './formulario-de-entrada';

export const DEPOIS_DA_ENTRADA = TELA_DE_CLIENTES;

export function EntradaParaClientes(): ReactElement {
  return <FormularioDeEntrada aoEntrar={() => window.location.assign(DEPOIS_DA_ENTRADA)} />;
}
