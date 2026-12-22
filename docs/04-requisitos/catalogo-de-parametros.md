# Catálogo de parâmetros

Estado: Rascunho · 20/12/2026

Parâmetro fica no código com valor versionado por inquilino. Nada de configuração solta em
variável de ambiente para regra de negócio.

| Parâmetro | Escopo | Padrão | Observação |
| --- | --- | --- | --- |
| Taxa-hora de mão de obra (レバーレート) | Inquilino | — | Obrigatório para serviço com tempo padrão (ADR-0009) |
| Alíquota do imposto de consumo | Inquilino | 10% | ADR-0016 |
| Modo de exibição do imposto | Inquilino | 外税 | 内税 ou 外税 |
| Regra de arredondamento do imposto | Inquilino | truncar (`TRUNCAR`) | Três valores aceitos: `TRUNCAR` (despreza a fração), `ARREDONDAR` (ao iene mais próximo) e `PARA_CIMA` (sobe ao iene seguinte). São os que a coluna `imposto_arredondamento` da oficina aceita desde a migração 0002. `[PREMISSA: o sentido de cada valor descrito aqui foi deduzido do nome; a migração só fixa os três nomes]` O padrão e o tratamento do empate em `ARREDONDAR` ficam a confirmar na OS-1A |
| Janelas de aviso de shaken | Inquilino | 90, 60, 30 dias | ADR-0008 |
| Idioma padrão da oficina | Inquilino | português | ADR-0007 |
| Idioma do usuário | Usuário | herda do inquilino | ADR-0007 |
| Fuso de operação | Sistema | JST | RG-004, fixo |
| Moeda | Sistema | JPY | RG-003, fixo |
