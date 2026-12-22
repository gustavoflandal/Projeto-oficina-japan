import { redirect } from 'next/navigation';

/** Quem chega pelo endereço do sistema vai para a entrada. A tela Início ainda não existe. */
export default function Raiz(): never {
  redirect('/entrar');
}
