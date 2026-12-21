---
name: registrar-decisao
description: Registrar uma decisão do projeto como ADR e manter as lacunas e o índice em dia. Use sempre que o dono do projeto decidir algo, confirmar uma proposta, ou quando uma lacuna for fechada ou aberta.
---

# Registrar decisão

Decisão não registrada não vale. Modelo em `docs/_modelos/adr-modelo.md`.

## Passos

1. Veja o último número em `docs/03-decisoes/README.md` e use o seguinte.
2. Crie `docs/03-decisoes/adr-NNNN-titulo-curto.md` com contexto, decisão, alternativas e
   consequências.
3. Estado:
   - **Aceita**: o dono do projeto afirmou ou confirmou.
   - **Proposta**: sugestão ainda não confirmada. Nunca marque como aceita uma recomendação sua.
   - **A revisar**: decisão anterior que pode ter sido afetada.
   - **Substituída por ADR-NNNN**.
4. Se a decisão veio da sua leitura de uma resposta curta ou ambígua, registre isso em "Leitura a
   confirmar".
5. Atualize o índice em `docs/03-decisoes/README.md`.
6. Atualize `docs/02-estrategia/lacunas-em-aberto.md`: marque a lacuna fechada com o ADR; abra as
   que a decisão criou.
7. Atualize no mesmo commit os documentos que a decisão afeta: DOC-00 se for regra global ou
   stack, o documento do módulo, o roteiro.
8. Decisão que substitui outra: marque a antiga como substituída e aponte para a nova.

## Cuidados

- Uma decisão por ADR.
- Escreva a consequência incômoda também: o que fica mais difícil.
- Não apague ADR. Substitua.
