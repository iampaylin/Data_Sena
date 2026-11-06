DATA SENA — Regras para a IA

Para a IA que está lendo isto: este arquivo define as regras permanentes do projeto. Leia-o inteiro e leia também o DESIGN.md antes de escrever qualquer código. As tarefas chegam separadamente, uma por mensagem; aqui ficam apenas as regras que valem para todas elas.

1. O projeto

Data Sena é um analisador e gerador de jogos da Mega-Sena em HTML + CSS + JavaScript puro, sem framework e sem build.

Item	Detalhe
Arquivos	index.html (estrutura, 3 abas), app.js (dados, estatística, geradores, backtest, renderização), style.css (tokens e componentes), DESIGN.md (identidade visual)
Gráficos	Chart.js 4.4.7 por CDN
Dados	API https://loteriascaixa-api.herokuapp.com/api/megasena
Persistência	localStorage, chave data_sena_user_bets_v2
Abas	1) Gerar Jogo · 2) Minhas Apostas · 3) Volante & Estatísticas
2. Protocolo de trabalho
Leia este arquivo e o DESIGN.md antes de escrever código.
Execute somente o que a mensagem do usuário pedir. Não adiante outras melhorias, não refatore, não renomeie e não reorganize o que não foi solicitado.
Se o pedido depender de algo que ainda não existe no código (um pré-requisito citado na mensagem), avise e pare.
Se algo for ambíguo ou conflitar com estas regras, pergunte antes de implementar.
Entregue os arquivos completos que foram alterados (não trechos soltos) e diga no início quais mudaram.
Ao final, informe:
(a) o que mudou;
(b) o que não foi tocado de propósito;
(c) como testar manualmente, conforme os critérios de aceite do pedido.
3. Regras de código
JavaScript puro. Não adicionar bibliotecas nem frameworks.
Preservar todos os IDs do HTML e a chave data_sena_user_bets_v2, salvo se o pedido disser o contrário.
Todo texto da interface em português do Brasil.
Comentários em português, explicando o porquê das decisões não óbvias.
Nada de cor, fonte ou raio "solto": use os tokens CSS do DESIGN.md. Nos gráficos, leia as cores dos tokens via getComputedStyle.
Máximo de 3 abas. Funcionalidade nova entra dentro de uma aba existente.
Interface responsiva (mobile até 640px) e sem travar durante cálculos pesados.
4. Honestidade estatística (regra mais importante)

A Mega-Sena é um sorteio uniforme e independente. A chance de sena é 1 em 50.063.860 e nenhum método aumenta a chance de acertar.

Nenhum texto, rótulo, cor ou número da interface pode sugerir previsão ou vantagem.
Proibido usar "recomendada", "melhor jogo", "maior chance", "otimizada" e equivalentes.
O esperado do acaso é 0,60 acertos por jogo (6 × 6 ÷ 60) e ≈ 1,03% de jogos com 3 ou mais acertos. Toda comparação de estratégia exibe essa referência.
Nunca inventar números ou dados de exemplo e mostrá-los como reais.
Todo teste de estratégia usa apenas dados anteriores ao sorteio testado (sem vazamento).
A única vantagem real é ganhar mais se acertar: evitar números e padrões populares (datas até 31, desenhos no volante) reduz a divisão do prêmio. É a base da estratégia Anti-Popular.
Estratégias definem o formato do jogo, não preveem resultado.
Diferenças dentro do ruído estatístico são rotuladas como "RUÍDO", nunca apresentadas como ganho.
5. Regras de design (resumo; o detalhe está no DESIGN.md)
Identidade: "um volante impresso, lido por um analista". Papel fosco, tinta preta, caneta azul, verde oficial.
Tipografia: IBM Plex Mono para dados, títulos, rótulos e botões. IBM Plex Sans para texto explicativo. Títulos e rótulos em MAIÚSCULAS.
Forma: raio máximo de 4px; sombra apenas dura e deslocada (2px 2px 0); sem gradiente, blur ou glow.
Cor: verde = ação principal e acerto. Azul = ação secundária e dado neutro ou frio. Vermelho = apenas erro e exclusão.
Gráficos: cada um responde uma pergunta (título em forma de pergunta), mostra a referência do acaso e tem uma linha de leitura. Uma cor de destaque por gráfico; o resto em cinza. Altura fixa e consistente.
Tom de voz: português do Brasil, direto, sem exagero; sem linguagem de promessa. Emoji só como ícone de aba ou estratégia, um por rótulo.
6. Padrões técnicos recomendados
Embaralhamento: Fisher-Yates (nunca sort(() => Math.random() - 0.5)).
Cálculos repetidos e pesados: memoizar e executar em blocos assíncronos, cedendo o controle da thread para a interface não congelar.
Gráficos em canvas escondido (aba ou <details> fechado): renderizar na primeira exibição e destruir a instância anterior antes de recriar.
Probabilidades teóricas: calcular por combinatória no código, nunca hardcoded.
localStorage: sempre dentro de try/catch, aceitando dados ausentes ou corrompidos.
7. Registro de decisões
Decisão	Motivo
Backtest walk-forward com baseline aleatório	Um backtest que usa o próprio sorteio testado vaza dados, e sem baseline não há como saber se algo supera o acaso
Anti-Popular é a única estratégia com efeito real	Reduz a divisão de prêmio; as demais não alteram a chance de acerto
Frio em azul, não vermelho	Frio não é erro; vermelho é reservado a erro e exclusão
Máximo de 3 abas	Evitar poluição; funcionalidade nova entra nas abas existentes
Sem dados de exemplo nas apostas	