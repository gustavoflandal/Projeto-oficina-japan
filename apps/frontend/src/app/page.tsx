import { redirect } from 'next/navigation';

/**
 * Quem chega pelo endereço do sistema vai para a lista de clientes, que manda para a entrada quem
 * não tem sessão. A tela Início ainda não existe (DOC-02 §6).
 */
export default function Raiz(): never {
  redirect('/clientes');
}
