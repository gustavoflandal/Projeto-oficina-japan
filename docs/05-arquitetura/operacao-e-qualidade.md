# Operação e qualidade

Estado: Rascunho inicial · 20/12/2026

## Ambiente

Docker Compose no desenvolvimento, herdado da fundação do portfólio. Hospedagem em região de
Tóquio na produção. A definição exata dos comandos de subida e da verificação de saúde é saída da
sessão FND-1.

## Definição de pronto

Comandos reais executados, saída colada no relatório da sessão, matriz requisito → arquivo →
teste, lacunas e débitos registrados. Duas execuções seguidas da bateria, zero testes pulados.
Sessão sem relatório não está encerrada.

## Testes que não são negociáveis

1. Isolamento entre inquilinos, contra PostgreSQL real.
2. Aritmética de dinheiro em iene: inteiro, sem ponto flutuante, com arredondamento do imposto
   conforme o parâmetro.
3. Janela de aviso de shaken na virada do dia em JST.
4. Webhook de cobrança: evento repetido não duplica efeito.
5. Importação: linha inválida não grava nada e é reportada.

## Operação por uma pessoa

O produto é mantido por um fundador solo, do outro lado do mundo em relação aos usuários. Isso é
requisito de arquitetura, não detalhe: nada que precise de intervenção manual no horário comercial
japonês. Erro precisa chegar com contexto suficiente para ser diagnosticado depois, não durante.

`[LACUNA-013]` Backup, retenção e procedimento de restauração não definidos.
