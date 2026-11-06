# DATA SENA — Documentação de Design

> Versão 0.1 · Registro da identidade visual atual, para que ela não se perca nas próximas mudanças.
> Regra de ouro: **toda mudança visual nova deve usar os tokens abaixo. Nada de cor, fonte ou raio "solto" no código.**

---

## 1. Identidade em uma frase

**Um volante lotérico impresso, lido por um analista.**
Papel fosco, tinta preta, caneta azul, verde oficial. Técnico e direto, sem decoração.

### Princípios

1. **Decisão primeiro.** A tela inicial mostra o jogo gerado e dois botões (gerar / salvar). O resto é secundário.
2. **Uma mensagem por bloco.** Cada gráfico ou tabela responde uma única pergunta, e o título diz qual.
3. **Honestidade estatística.** Nenhum número na interface pode sugerir uma vantagem que os dados não sustentam (ver seção 8).
4. **Papel e tinta, não neon.** Superfícies chapadas, bordas finas, sombras duras e pequenas. Sem gradientes, sem blur, sem glow.
5. **Dado em monoespaçada.** Tudo que é número, rótulo técnico ou botão usa a fonte mono; texto explicativo usa a sans.

---

## 2. Tokens de cor

| Token | Hex | Uso |
|---|---|---|
| `--c-loterias` | `#0D6938` | Verde oficial. Ação principal, destaque positivo, acertos |
| `--c-loterias-dark` | `#084725` | Hover/borda do verde |
| `--c-loterias-soft` | `#EBF5F0` | Fundo de badges e tags verdes |
| `--c-papel` | `#F4F5F1` | Fundo da página, campos, cabeçalhos de tabela |
| `--c-card` | `#FFFFFF` | Cartões e superfícies |
| `--c-tinta` | `#161C19` | Texto principal e dezenas |
| `--c-tinta-muted` | `#58655E` | Texto secundário, rótulos |
| `--c-caneta` | `#1B4D89` | Ação secundária, links, seleção manual |
| `--c-caneta-soft` | `#EEF4FA` | Fundo de elementos azuis |
| `--c-alerta` | `#B91C1C` | Erro e exclusão |
| `--c-borda` | `#D8DCD4` | Todas as linhas divisórias |

Cores auxiliares já em uso (âmbar para "acumulou" / quina): fundo `#FEF3C7`, texto `#92400E`.

**Regras de uso**
- Verde = ação principal e "o que importa". Azul = ação secundária e dados neutros. Vermelho = **apenas** erro/exclusão.
- ⚠️ Hoje o vermelho também marca dezenas "frias" (volante e gráfico). Frio não é erro. **Trocar por azul `--c-caneta`** (ver seção 6).
- Dezenas sempre em tinta sobre papel/branco; só ficam verdes quando acertaram.

---

## 3. Tipografia

| Papel | Fonte | Pesos |
|---|---|---|
| Dados, títulos, botões, rótulos | **IBM Plex Mono** | 500 · 600 · 700 · 800 |
| Texto corrido e descrições | **IBM Plex Sans** | 400 · 500 · 600 · 700 |

Base `html { font-size: 15px }`.

| Elemento | Tamanho | Peso |
|---|---|---|
| Marca (DATA SENA) | 18px | 800, `letter-spacing: -0.5px` |
| Dezena em destaque | 22px | 800 |
| Título de seção | 13px | 800, MAIÚSCULAS |
| Subtítulo | 12px | 700 |
| Corpo | 13px | 400 |
| Rótulo / cabeçalho de tabela | 10px | 700, MAIÚSCULAS |

Títulos e rótulos sempre em **MAIÚSCULAS** na mono.

---

## 3.1 Forma, espaço e profundidade

- **Raio:** `4px` (cartões), `3px` (botões grandes e dezenas), `2px` (chips, badges, campos). Nunca arredondar mais que isso. Pílula só no contador da aba.
- **Bordas:** `1px solid var(--c-borda)` padrão. `2px` verde só no cartão principal do gerador.
- **Sombra:** apenas sombra dura deslocada (`2px 2px 0 cor`). Sem blur.
- **Espaçamento:** múltiplos de 2px; padding de cartão `18–24px`; espaço entre blocos `14px`.
- **Largura máxima:** `960px`, centralizado.
- **Movimento:** transições de `0.15–0.3s`, apenas opacidade/cor. Nada de animação decorativa.

---

## 4. Componentes

| Componente | Classe | Descrição |
|---|---|---|
| Dezena grande | `.big-ball` | 56×56, borda 2.5px tinta, fundo branco, número mono 22px |
| Dezena mini (cabeçalho) | `.mini-ball` | 28×28, fundo verde, texto branco |
| Chip de dezena | `.bet-chip` | 26×26, papel + borda; `.hit` = verde com texto branco |
| Botão principal | `.btn-main-generate` | Verde cheio, borda verde escura |
| Botão de salvar | `.btn-main-save` | Azul suave, vira azul cheio no hover |
| Botão pequeno | `.btn-primary` / `.btn-secondary` | 11px mono, raio 2px |
| Excluir | `.btn-danger-sm` | Vermelho suave, só para ação destrutiva |
| Badge de status | `.status-badge` | `.sena` verde · `.quina` âmbar · `.quadra` azul · `.pending` cinza |
| Cartão de foco | `.focus-hero-card` | Borda verde 2px + sombra dura verde |
| Seção | `.clean-section` | Branco, borda fina, título com linha inferior |
| Tabela | `.simple-table` | Cabeçalho papel, mono 10px, linhas com borda inferior |
| Volante de frequência | `.volante-grid` | Grade 10×6 (6×10 no mobile) com barra térmica de 3px na base |
| Toast | `.toast` | Tinta escura, borda esquerda verde 4px |

---

## 5. Layout e navegação

```
Cabeçalho compacto (marca · último sorteio · prêmio)
────────────────────────────────────────────────
[🎯 GERAR JOGO] [📝 MINHAS APOSTAS] [📊 VOLANTE & ESTATÍSTICAS]
```

- **Gerar jogo:** cartão de foco → ranking/backtest.
- **Minhas apostas:** resumo em 1 linha → tabela com conferência automática.
- **Volante & estatísticas:** volante → pares/trios → histórico → (colapsável) gráficos detalhados.
- Máximo de **3 abas**. Nova funcionalidade entra dentro de uma aba existente, não como aba nova.

---

## 6. Diretrizes de gráficos (para deixá-los menos confusos)

Problemas atuais: 6 gráficos de barra parecidos, cores hardcoded, nenhum diz "o que isso significa", e o volante já mostra a mesma informação de "quentes/frios".

**Regras**

1. **Cada gráfico tem um título-pergunta** e uma linha de leitura. Ex.: "Quais faixas saem mais?" + "A distribuição é praticamente uniforme: nenhuma faixa se destaca."
2. **Uma cor de destaque por gráfico.** Resto em cinza (`--c-borda` / `--c-tinta-muted`). Destaque só no que importa.
3. **Sempre mostrar a linha de referência do acaso** (frequência esperada = jogos × 6 ÷ 60). Sem ela, o gráfico induz a ver padrão onde há ruído.
4. **Sem cores semânticas erradas.** Frio = azul `--c-caneta`, quente = verde `--c-loterias`, **nunca vermelho**.
5. **Cores vêm dos tokens** (ler via `getComputedStyle`), não de hex no JS.
6. **Remover redundância:** "Top 20 quentes" e "Top 20 frias" saem; o volante já cobre. Mantê-los fundidos em um único gráfico ordenado de 01 a 60 com a linha do esperado.
7. **Grade leve** (`--c-borda`), sem grade vertical, eixos em mono 10px.
8. **Soma por sorteio:** mostrar a faixa P20–P80 como área sombreada e a média móvel como única linha forte; os pontos brutos ficam em cinza claro.
9. **Altura fixa e proporção consistente** em todos os gráficos do mesmo grupo.

**Conjunto proposto (de 6 para 4)**
| Gráfico | Pergunta que responde |
|---|---|
| Frequência 01–60 vs. esperado | Alguma dezena foge do acaso? |
| Faixas (dezenas) | Os números se espalham por todo o volante? |
| Pares/ímpares | Qual combinação é mais comum? (3P/3I domina) |
| Soma com faixa P20–P80 | Onde costuma cair a soma? |

---

## 7. Tom de voz

- Português do Brasil, direto, sem exagero.
- Rótulos em MAIÚSCULAS na mono; descrições em frase normal.
- Emojis apenas como ícone de aba/estratégia, 1 por rótulo.
- Evitar linguagem de promessa: nada de "melhor jogo", "maior chance de ganhar", "recomendada".

---

## 8. Princípios do algoritmo (identidade estatística)

A Mega-Sena é um sorteio aleatório uniforme: **nenhum método aumenta a chance de acerto** (1 em 50.063.860 para a sena). O produto precisa refletir isso.

1. **Esperado do acaso:** 6 dezenas × 6 sorteadas ÷ 60 = **0,60 acertos por jogo**. Toda estratégia é comparada a esse valor.
2. **Backtest sem vazamento (walk-forward):** a estratégia só pode usar sorteios **anteriores** ao sorteio testado. Hoje o backtest gera o jogo usando os próprios sorteios que ele confere.
3. **Baseline obrigatório:** todo ranking inclui a linha "Aleatório puro". Se a diferença for ruído, a tela diz isso.
4. **Sem números fabricados:** remover o valor padrão `3.40` de "acertos médios", que não corresponde a nenhum cálculo.
5. **Onde existe vantagem real:** não em acertar mais, e sim em **ganhar mais caso acerte** — evitar números e padrões populares (datas até 31, desenhos no volante) reduz a divisão do prêmio. É a base da estratégia Anti-Popular.
6. **"Baseado nos últimos resultados"** entra como estratégia com **peso decrescente por recência** (sorteios recentes pesam mais), sempre rotulada como "foco no recente", sem promessa de vantagem.
7. **Restrições estruturais** (soma P20–P80, paridade 2–4, dispersão, sem 3 consecutivos) são mantidas: não aumentam a chance, mas evitam jogos muito raros e muito populares.

---

## 9. Checklist para qualquer mudança futura

- [ ] Usa apenas tokens de cor, raio e fonte desta página?
- [ ] O gráfico novo tem pergunta, linha de leitura e referência do acaso?
- [ ] Nenhum texto promete vantagem estatística?
- [ ] Mobile (≤640px) continua legível?
- [ ] Máximo de 3 abas preservado?

---

## 10. Pendências de design identificadas

- Trocar vermelho por azul nas dezenas frias (volante e gráfico).
- Ler cores dos gráficos a partir dos tokens CSS.
- Reduzir os gráficos de 6 para 4 e adicionar linha de leitura.
- Adicionar linha "Aleatório puro" ao ranking e corrigir o backtest.
- Trocar o rótulo "ESTRATÉGIA RECOMENDADA (#1 NO BACKTEST)" por algo que não sugira vantagem.