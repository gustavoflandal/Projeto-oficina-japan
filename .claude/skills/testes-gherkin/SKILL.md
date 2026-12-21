---
name: testes-gherkin
description: Transformar cenário de especificação em teste. Use ao escrever cenário no documento do módulo ou ao implementar o teste correspondente.
---

# Cenário vira teste, literalmente

O cenário escrito na especificação é o teste. Não se reescreve, não se "adapta", não se resume.

## Como escrever o cenário

```gherkin
Cenário: serviço com tempo padrão sem taxa-hora configurada
  Dado uma oficina sem taxa-hora configurada
  E um item de catálogo com tempo padrão de 90 minutos
  Quando o item é lançado em uma ordem de serviço
  Então a linha não é aceita
  E a mensagem indica que falta configurar a taxa-hora
```

- Um comportamento por cenário.
- `Dado` descreve estado, não ação do usuário.
- `Então` é verificável sem interpretação. "Funciona corretamente" não é `Então`.
- Valor em iene inteiro, data em JST.

## Como virar teste

1. Um teste por cenário, com o mesmo nome do cenário.
2. O teste referencia o ID da regra, para a matriz do relatório.
3. Teste de integração roda contra PostgreSQL real. Simulação é proibida.
4. Teste pulado conta como falhando.

## Cobertura mínima por regra

O caminho certo, o caso torto e o limite. Regra `[INVIOLÁVEL]` sem teste do caso torto está
incompleta.
