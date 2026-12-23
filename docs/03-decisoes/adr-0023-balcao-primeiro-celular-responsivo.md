# ADR-0023 — O balcão primeiro, o celular responsivo

Estado: Aceita · 22/12/2026

## Contexto

O design aprovado (§5) pede aplicação web responsiva e PWA instalável, "navegador no balcão e no
celular", e o `telas-e-navegacao.md` descreve barra lateral fixa no balcão e menu inferior reduzido
no celular.

A CAD-1 construiu só a largura de celular, **sem decisão**: o implementador seguiu a linguagem da
tela de entrada, que já era estreita, e a tarefa não dizia nada. Não há layout de balcão, não há
barra lateral e não há navegação alguma fora das telas de cliente.

## Decisão

**O balcão vem primeiro.** As telas são desenhadas para tela grande, com a barra lateral do
`telas-e-navegacao.md`, e ficam responsivas o bastante para funcionar no celular — sem otimizar
para ele.

## Alternativas consideradas

- **Celular primeiro**, mantendo o que existe. Faria sentido se o uso mais comum fosse o mecânico
  com o celular no pátio. Não é: cadastro, ordem de serviço e catálogo são trabalho de balcão, com
  teclado e tela grande.
- **Os dois com o mesmo cuidado.** Dobra o trabalho de tela e de teste numa fase em que o produto
  ainda não tem oficina-piloto para dizer onde dói.

## Consequências

- As telas de cliente da CAD-1A precisam de retrabalho: nasceram estreitas.
- A barra lateral passa a existir, com as entradas que o `telas-e-navegacao.md` já lista. As que
  apontam para módulos inexistentes ficam visíveis e desabilitadas, ou fora — decisão de quem
  construir, registrada no relatório.
- O celular continua funcionando e deixa de ser medido com cuidado. Quando a oficina-piloto
  aparecer (LACUNA-009), é a primeira coisa a confirmar com ela.
- Fica mais difícil: PWA instalável no celular continua no design aprovado e agora tem menos
  atenção. Se virar requisito, volta como sessão própria.
