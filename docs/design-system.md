# Design system — Alô Cidadão

Serviço público usado por pessoas de todas as idades, muitas vezes na rua, sob sol e com rede fraca. A prioridade é **legibilidade e clareza**, não decoração. Estilo: _Accessible & Ethical_ (alto contraste, texto grande, sem efeitos), recomendado pelo ui-ux-pro-max para serviços de governo.

As telas ficam em `design/alocidadao.pen` (Pencil), usando as mesmas variáveis abaixo. As cores e a logo seguem o guia de marca.

## Marca

Fonte: guia de marca do Alô Cidadão (`../guia de marca/`, fora do git). Os recortes usados no Pencil ficam em `design/marca/`:

- `logo.png`: símbolo + "Alô Cidadão" + "Você faz uma cidade melhor". Usado na abertura (tela 0) e na entrada do app (tela 1).
- `simbolo.png`: balão com as pessoas. Usado no menu do painel web, no backoffice e no ícone do app.
- `onda.png`: o grafismo azul, verde e amarelo sozinho, para fundo branco.
- `abertura.png`: o fundo da abertura do app (tela 0). É branco no alto e, embaixo, mostra a cidade e a faixa verde e amarela, que somem no branco acima dos prédios. A logo colorida fica no centro.
- `painel-login.png`: o lado azul do login do painel (W0a e W0b), com o horizonte da cidade e a faixa verde e amarela do guia surgindo do azul. O texto fica na parte lisa de cima.

Esses recortes saíram de uma imagem e servem só para os protótipos. **Para o app e o site, pedir ao designer os arquivos vetoriais (SVG/PDF) e a versão negativa.**

Regras de uso:

- Em fundo claro, o símbolo vai direto, sem moldura. Em fundo azul ou escuro, vai dentro de um quadrado branco de cantos arredondados, como no ícone do app.
- O nome "Alô Cidadão" só aparece na fonte da logo quando é a própria logo. Em menus, o nome ao lado do símbolo usa a fonte de títulos.
- A logo nunca é recolorida, distorcida nem colocada sobre foto.

## Cores

A paleta vem do guia de marca. Verde e amarelo **não passam no contraste para texto sobre branco**, então entram como cor de ícone, fundo de ícone e grafismo. Os textos usam as versões derivadas. Todos os pares de texto passam no WCAG AA (4,5:1), e as bordas de campos e ícones passam no mínimo de 3:1.

### Cores da marca

| Token                 | Hex       | Nome no guia    | Uso                                                          | Contraste                             |
| --------------------- | --------- | --------------- | ------------------------------------------------------------ | ------------------------------------- |
| `primary`             | `#0057B8` | Azul Confiança  | Ação principal, seleção, links, categorias de infraestrutura | 6,9:1 sobre branco                    |
| `brand-green`         | `#009E60` | Verde Cidadania | Fundo de ícone (ícone branco), grafismos; nunca texto        | branco sobre ele 3,5:1 (ícone)        |
| `brand-yellow`        | `#F2C300` | Amarelo Energia | Fundo de ícone (ícone escuro), grafismos; nunca texto        | `#0F172A` sobre ele 10,7:1            |
| `bg`                  | `#F5F7FA` | Cinza Neutro    | Fundo das telas                                              | —                                     |
| `brand-green-on-blue` | `#3DDC97` | —               | Destaque em título grande sobre o azul (login do painel)     | 3,9:1 sobre `primary` (só texto ≥ 24) |
| `on-brand-green`      | `#FFFFFF` | —               | Ícone sobre `brand-green`                                    | 3,5:1 (ícone)                         |
| `on-brand-yellow`     | `#0F172A` | —               | Ícone sobre `brand-yellow`                                   | 10,7:1                                |

### Cores da interface

| Token              | Hex       | Uso                                                 | Contraste                                      |
| ------------------ | --------- | --------------------------------------------------- | ---------------------------------------------- |
| `surface`          | `#FFFFFF` | Campos, cartões, rodapé                             | —                                              |
| `text-primary`     | `#0F172A` | Texto principal                                     | 16,6:1 sobre `bg`                              |
| `text-secondary`   | `#475569` | Texto de apoio, legendas                            | 7,1:1 sobre `bg`                               |
| `text-placeholder` | `#5B6B82` | Exemplo dentro de campos                            | 5,1:1 sobre `bg`                               |
| `border`           | `#E2E8F0` | Divisórias (decorativas)                            | —                                              |
| `border-input`     | `#7C8798` | Contorno de campos e opções tocáveis                | 3,6:1 sobre branco                             |
| `primary-strong`   | `#003F87` | Botão pressionado                                   | 10,2:1 sobre branco                            |
| `primary-soft`     | `#E6EFFA` | Fundo de opção selecionada                          | `primary` 5,9:1                                |
| `on-primary`       | `#FFFFFF` | Texto e ícone sobre `primary`                       | 6,9:1                                          |
| `success`          | `#007A4A` | Concluída, confirmações (verde da marca escurecido) | 5,4:1 sobre branco                             |
| `success-soft`     | `#E6F5EE` | Fundo de status concluída                           | `success` 4,8:1                                |
| `warning`          | `#A14A08` | Atraso, impedimento                                 | 6,0:1 sobre branco, 5,2:1 sobre `primary-soft` |
| `warning-soft`     | `#FEF3C7` | Fundo de aviso                                      | —                                              |
| `danger`           | `#B91C1C` | Erros, ações destrutivas                            | 6,5:1 sobre branco                             |
| `danger-soft`      | `#FEE2E2` | Fundo de erro                                       | —                                              |
| `warning-strong`   | `#78350F` | Texto âmbar sobre `warning-soft` (app do agente)    | 8,1:1 sobre `warning-soft`                     |

Cor nunca é o único sinal: seleção leva ícone de check, status leva rótulo em texto.

### Cores dos status

| Status                 | Aviso no detalhe (fundo / borda e ícone) | Selo no cartão da lista                |
| ---------------------- | ---------------------------------------- | -------------------------------------- |
| Aberta                 | `#F1F5F9` / `border-input`               | fundo `border`, texto `text-secondary` |
| Em atendimento         | `primary-soft` / `primary`               | `primary-soft`, texto `primary`        |
| Aguardando confirmação | `warning-soft` / `warning`               | `warning-soft`, texto `warning`        |
| Concluída              | `success-soft` / `success`               | `success-soft`, texto `success`        |
| Recusada               | `danger-soft` / `danger`                 | `danger-soft`, texto `danger`          |
| Cancelada              | `#F1F5F9` / `border-input`               | fundo `border`, texto `text-secondary` |

### Valores literais do Pencil

Usados nas telas sem virar token da marca (no app ficam nomeados em `apps/mobile/src/ui/theme.ts`):

| Valor                | Uso                                                          |
| -------------------- | ------------------------------------------------------------ |
| `#F1F5F9`            | Fundo do aviso "Aberta" no detalhe                           |
| `#0F172AB3`          | Pílulas e botões sobre foto (contador de fotos, Remover)     |
| `#0F172AD9`          | Fim do gradiente escuro sobre a foto (começa em `#0F172A00`) |
| `#0F172A8C`          | Escurecimento atrás do painel (5b)                           |
| `#FFFFFFF2`          | Barra de abas e pílula de local sobre a foto                 |
| `#FFFFFF26`          | Botão Fechar da galeria                                      |
| `#CBD5E1`            | Alça do painel e textos da galeria                           |
| `#334155`            | Borda das fotos vizinhas na galeria                          |
| `#94A3B8`, `#64748B` | Fundos da pilha de fotos                                     |
| `#78350F`            | Virou o token `warning-strong` (`warningStrong` no app)      |

### Modo escuro (app mobile)

O app segue o tema do aparelho (`userInterfaceStyle: automatic`). Os valores ficam em `apps/mobile/src/ui/palette.ts`. Nos componentes, as cores vêm dos hooks `useColors()` e `makeStyles()` de `ui/theme.ts`, nunca de constantes fixas. Os modelos de tela guardam o **nome do papel** (`'warningSoft'`), e o componente resolve a cor do tema.

- `primary`, `success`, `warning` e `danger` são cores de texto, ícone e contorno. No escuro, elas clareiam: `#6AA6F0`, `#4CC38A`, `#F0A040` e `#F87171`. Todas passam 4,5:1 sobre a superfície escura.
- Os preenchimentos com branco por cima usam os papéis `primaryFill`, `successFill`, `warningFill` e `dangerFill`. Valem para botões, círculos de categoria, marcadores, o selo "Nova" e o botão Nova. Esses papéis são **iguais nos dois temas**: a marca continua nos botões.
- Base do escuro:
  - fundo `#0B1120` e superfície `#162032`;
  - texto `#F1F5F9` e secundário `#B6C2D2`;
  - borda decorativa `#26334A` e contorno de campo `#6B7A90` (3,7:1);
  - `primarySoft` `#173458` e `warningStrong` `#FCD9A0`.
- **Marca no escuro:**
  - a entrada usa a logo negativa (`assets/logo-negativa.png`);
  - o símbolo vai num quadrado branco de cantos arredondados;
  - a abertura continua clara (decisão em aberto na etapa 1 do adaptive).
- Pílula "Agente": fundo `text-primary` com texto `surface`. A combinação se inverte sozinha no escuro.

### Categorias

O guia agrupa os ícones em três cores. Cada categoria pertence a um grupo, e o ícone aparece num círculo cheio da cor do grupo:

| Grupo             | Círculo        | Ícone     | Categorias do catálogo padrão                   |
| ----------------- | -------------- | --------- | ----------------------------------------------- |
| Infraestrutura    | `primary`      | branco    | Buraco na via, Iluminação, Calçada, Sinalização |
| Meio ambiente     | `brand-green`  | branco    | Lixo e entulho, Poda de árvore, Esgoto          |
| Serviços públicos | `brand-yellow` | `#0F172A` | Animal, Outro                                   |

O grupo é um campo da categoria. A prefeitura escolhe o grupo ao criar uma categoria nova.

Na categoria selecionada, o ícone continua visível e ganha um selo verde com check no canto.

## Tipografia

- **Títulos:** Lexend (600; 500 nos rótulos de campo). Criada para leitura fácil.
- **Texto:** Source Sans 3 (400, 500 em chips e itens, 600). Peso 700 só no selo "Nova" do cartão de atividade do agente (12/700 no Pencil); o app carrega só até 600, então desenha o selo em 600 até a fonte 700 entrar.
- Escala usada no Pencil, de 12 a 26:
  - Lexend: 26 título das telas de cadastro · 24 título de lista, perfil e 5c · 22 título do painel 5b · 20 título do detalhe · 18 cabeçalho da tela 5 e seções · 17 seções do detalhe · 16/500 rótulos de campo.
  - Source Sans 3: 17 botões e valores de campo · 16 corpo · 15 secundário, chips, termos e avisos · 14 legendas · 13 metadados do cartão · 12 rótulos da barra de abas.
- **Corpo de texto nunca abaixo de 16** (evita zoom no iOS e ajuda quem lê com dificuldade). Abaixo de 16 só textos curtos de apoio: avisos e termos (15), legendas (14), metadados do cartão (13) e rótulos da barra de abas (12).
- Respeitar o tamanho de fonte do sistema (Dynamic Type / escala do Android) sem cortar texto.

## Espaçamento, forma e toque

- Ritmo de 4/8: 8, 12, 16, 20 (margem lateral), 24–28 (entre seções).
- Raios: caixa de seleção 6 · galeria 12 · dígitos do código, selos e quadrado de ícone 14 · campos 16 · cartões, opções e chips 20 · painel 28 · barra de abas 34. Botões em pílula (raio = metade da altura: 56 → 28, 52 → 26, 48 → 24); pílulas sobre foto 22–24. Avatares e marcadores em círculo.
- Alvos de toque ≥ 48 de altura (botões e campos com 56); opções de categoria numa grade de 3 colunas, com 100 de altura e o ícone em cima do nome; com a fonte do sistema a partir de 130%, a grade passa a 2 colunas. Desde a etapa 1 do adaptive, todo alvo chega a 48 de toque (44 no iOS), mesmo quando o desenho é menor: chips de 32, "Ajustar" de 40 e adicionar foto de 36 ganham a margem de toque.
- Ícones: Lucide, traço uniforme, 20–24 nas ações; selos de 14–16 e ícone de estado vazio maior.
- Sem sombras e gradientes na interface; separação por contorno e fundo. Exceções permitidas:
  - os fundos da marca (cidade e faixa verde e amarela), só na abertura do app e no login do painel;
  - o gradiente escuro sobre a foto da Nova solicitação (de `#0F172A00` a `#0F172AD9`), para a pílula de local e o contador terem contraste;
  - o escurecimento translúcido (`#0F172A8C`) atrás do painel que sobe de baixo (5b);

## Barra de abas e ação Nova

Desde a etapa 1 do adaptive (22/11/2026), o app usa a **barra de abas nativa** de cada sistema (`NativeTabs` do expo-router): barra de abas do iOS e barra de navegação do Material no Android. O app só tematiza as cores: ícone e rótulo ativos em `primary`, inativos em `text-secondary`, fundo `surface` e, no Android, o indicador em `primary-soft`. Ícones das abas: SF Symbols no iOS e Material Symbols no Android.

- Cidadão: `Solicitações` (`list.bullet` / `list`) e `Perfil` (`person` / `person`).
- Agente: `Atividades` (`list.clipboard` / `assignment`) e `Perfil`.

A barra só tem seções. **Nova solicitação** é uma ação e fica na lista (`ui/NewRequestAction.tsx`):

- **Android:** FAB estendido do Material no canto inferior direito, com 56 de altura e raio 16, câmera e "Nova", em `primaryFill`, com elevação de nível 3.
- **iOS:** botão grande "Nova solicitação" com câmera, de 52 de altura e em cápsula, fixo acima da barra de abas, com margem de 20 nas laterais.
- As duas versões usam a fonte do sistema. A lista deixa espaço no fim para o último cartão não ficar embaixo da ação.

## Cabeçalho e voltar

Desde a etapa 1 do adaptive, as telas internas usam o **cabeçalho nativo** da pilha, pelo `ui/ScreenHeader.tsx`. O cabeçalho próprio (círculo de 44 com seta) saiu.

- **Voltar:** é o do sistema. No Android, seta no app bar, com o gesto e o botão de voltar e a prévia do gesto ligada (`predictiveBackGestureEnabled`). No iOS, chevron "Voltar" e o deslizar da borda. Quando a tela abre sem nada atrás (por exemplo, pelo push), um voltar de reserva leva para o início.
- **Fechar uma tarefa** (Nova, Concluir, Impedimento, permissão de local, cidade não atendida): X no Android e "Cancelar" no iOS. Quando a tarefa tem dados, o gesto de voltar também pede a confirmação de descartar.
- **Título:** fonte do sistema. Com subtítulo (protocolo, categoria e endereço), o título fica à esquerda no Android e centralizado no iOS. Os títulos grandes das telas de cadastro e de perfil continuam no corpo, em Lexend.
- **Cores:** fundo `bg`, sem linha embaixo. No Android, os ícones do app bar ficam na cor do texto; no iOS, as ações ficam em `primary`.

## Diálogos e painéis

- **Confirmação** (`ui/ConfirmDialog.tsx`: descartar, cancelar, sair e excluir conta):
  - **iOS:** o alerta nativo, com o confirmar em vermelho quando a ação é destrutiva. O alerta fecha ao tocar, então a ação em andamento aparece num indicador sobre a tela.
  - **Android:** o diálogo do Material 3, com raio 28, padding 24, título de 24, mensagem de 16 e botões de texto à direita (cancelar em `primary`, destrutivo em `danger`). O carregando aparece no próprio botão. Não usamos o `Alert` do Android porque o tema nativo do app ainda é o AppCompat, e o diálogo que ele entrega é o antigo (botões em caixa alta, sem a cor da marca).
- **Painel que sobe de baixo** (`ui/BottomSheet.tsx`, aviso de solicitação parecida):
  - **iOS:** a folha nativa (`pageSheet`), que fecha arrastando.
  - **Android:** o painel inferior do Material 3, com escurecimento, cantos superiores de 28 e alça de 32x4.

## Escolha entre poucas opções

`ui/ChoiceBar.tsx` serve para os filtros da lista (Todas, Em andamento, Concluídas) e para o Lista/Mapa do agente.

- **iOS:** o controle segmentado nativo (`@react-native-segmented-control/segmented-control`), seguindo o tema do aparelho.
- **Android, filtros:** chips de filtro do Material 3, com 32 de altura (48 de toque), raio 8 e contorno `border-input`. O marcado tem fundo `primary-soft`, sem contorno, e check.
- **Android, Lista/Mapa:** botões segmentados do Material 3, com 40 de altura (48 de toque), em cápsula e com divisórias. O marcado tem fundo `primary-soft` e o check no lugar do ícone.

Alvos de toque sobre a foto da Nova: o botão de adicionar foto tem 36 visíveis e 48 de toque, e fica sempre branco, porque está sobre a pílula escura. O "Ajustar" tem 40 visíveis e 48 de toque.

## Componentes do app do agente

Telas em `docs/superpowers/specs/2026-10-24-telas-agente-pencil.md`; no app, em `apps/mobile/src/ui/agent/` e `apps/mobile/src/ui/ModePill.tsx`.

- **Faixa offline** (A1): largura total, fundo `warning-soft`, ícone `wifi-off` 18 em `warning`, texto 15/600 em `warning-strong`. Some quando há rede. Nas telas de envio (A3/A4) o aviso fica no rodapé: "Funciona sem internet: enviamos quando conectar."
- **Pílula de modo** (topo): padding 8/12, gap 6, raio 20, ícone 16, texto 14/600; toque chega a 44 com `hitSlop`. `Agente` (`hard-hat`): fundo `text-primary`, ícone e texto brancos. `Cidadão` (`user`): fundo `surface`, borda `border`, texto `text-primary` (sem desenho no Pencil).
- **Lista/Mapa (A1):** ver "Escolha entre poucas opções".
- **Cartão de atividade** (A1): raio 20, fundo `surface`, borda `border` 1; a atividade nova tem borda `primary` 2 e o selo "Nova" (`primary`, texto branco 12). Tipo 17/600, endereço 15 em `text-secondary`, distância 15/600 em `primary` com `navigation`. Embaixo: selo de status, chip de relatos (fundo `bg`, `users` 14, texto 14) e o tempo (13).
- **Selo de status do agente**: sem ícone (o rótulo é o sinal além da cor). Atribuída `border`/`text-secondary`; Em execução `primary-soft`/`primary`; Ajuste pedido `warning-soft`/`warning`; Aguardando revisão `success-soft`/`success`; Impedida `danger-soft`/`danger`. O painel usa os mesmos tons na coluna Atividade de Em atendimento (`workOrderTone`, em `ui/status-tone.ts`); Impedida é a exceção à regra do vermelho só para ação destrutiva, porque é a mesma cor que o agente vê no app.
- **Cartão do gestor** (A2/A5): raio 20, padding 16, borda 1. Azul nas instruções (`primary-soft`, borda e título `primary`); âmbar no ajuste pedido (`warning-soft`, borda `warning`, título `warning-strong`). Texto 16 em `text-primary`, autor 14 em `text-secondary`.
- **Opção de motivo** (A4, escolha única): linha de 56, raio 16, fundo `surface`, borda `border-input`. Selecionada: `primary-soft`, borda `primary` 2, texto 600 em `primary` e o ícone trocado por `circle-check` (diferente da categoria, que mantém o ícone e ganha selo).
- **Botão primário em `warning`** ("Enviar ao gestor" da A4): pílula `warning` com texto branco (5,0:1), pressionado em `warning-strong`.
- **Faixa de local** (A3): raio 16, padding 14, gap 10, texto 15/600. No local: `success-soft` com texto `success`. Longe ou sem posição: `warning-soft` com `map-pin-x`/`map-pin-off` e texto `warning-strong`. Lendo a posição: fundo `#F1F5F9`, indicador e texto `text-secondary`. Nunca bloqueia o envio.

## Painel WEB

Telas em `docs/superpowers/specs/2026-10-26-telas-painel-pencil.md`; no painel, em `apps/web/src/`. Os tokens moram em `apps/web/src/styles/tokens.css` como variáveis CSS com os mesmos nomes (`--primary`, `--text-secondary`…), inclusive `--warning-strong` (`#78350F`, texto âmbar sobre `warning-soft`). Desenho para 1440x900. Listas, tabelas e painéis rolam por dentro; a página nunca rola de lado. Três faixas:

- **1280 ou mais**: o desenho completo.
- **De 768 a 1279** (notebook pequeno, tablet): os menus do painel e do backoffice viram trilho de ícones de 72 (o rótulo continua no nome acessível e aparece numa dica escura ao lado do ícone no hover e no foco do teclado, `data-tip`, na altura do item mesmo com o menu rolado, no lugar do `title`, que demorava e não aparecia no foco; no toque, só no foco; o contador vira selo no canto do ícone); a lista das filas mestre-detalhe estreita para 280; abaixo de 1100 o painel da ocorrência e o editor de categoria flutuam sobre o conteúdo em vez de espremê-lo; as colunas da triagem e da fila apertam para o `Abrir` caber. Na `DataTable`, coluna marcada `secondary` (ex.: "Tempo" em Em atendimento) sai da tela nessa faixa e volta no celular como linha do cartão.
- **Até 767** (celular): o menu vira **barra inferior** fixa (64) com Mapa, Fila, Atendimento e Relatos (os itens com `shortLabel`), o sino e "Mais", que abre um painel com o resto (configuração, termos e Sair); o conteúdo reserva os 64 de baixo e os avisos sobem acima da barra. Tabelas viram **cartões**: a primeira coluna é o título, a ação (ou o `⋯`) fica à direita e o resto empilha (na `DataTable`, cada valor vem com o nome da coluna). Os filtros do mapa, de Minha fila, de Em atendimento e de Todos os relatos recolhem num botão "Filtros (n)" (`TopBar activeFilters`), com o que está ativo ao lado dele enquanto fechado (`activeSummary`, de `filterSummary`: "Aberta · últimos 30 dias"; o período por extenso vem de `periodPhrase`); a busca fica à vista na linha do título. "Limpar filtros" (`ClearFiltersButton`) fecha a linha de filtros nas quatro telas, só com filtro ativo; não apaga a busca nem a secretaria da fila. O vazio de Todos os relatos diz se foi a busca, os filtros ou os dois e oferece o botão que limpa o que estiver ativo. Falha ao carregar mostra a mensagem com "Tentar de novo" embaixo (`LoadError`), como o shell, em toda lista, aba da fila, detalhe (Revisão, Impedimentos, painel do ponto) e no Mapa, num cartão sobre o mapa (no celular, à direita dos botões de zoom), para o mapa vazio nunca querer dizer "não sei". Só a ocorrência que mudou (juntada, separada) fica sem o botão: tentar de novo não a traz. Trocar de página leva ao começo da lista nova, com o foco nela e a página anunciada ("Relatos, página 2 de 3"). Com uma secretaria escolhida, a aba Todas da fila mostra o número dela. Na tela baixa (até 700 de altura) o subtítulo fica numa linha; quem tem o essencial no fim (as atrasadas, a instrução da aba) passa a versão curta (`subtitleShort`), e o leitor de tela segue lendo o inteiro; com uma secretaria escolhida, a fila abre a versão curta pelo nome dela e as atrasadas vão na forma compacta ("Obras · 13 atrasadas, até 49 dias"); quando nem tudo está atrasado, o tamanho da fila vem junto ("3 de 13 atrasadas"); a legenda começa fechada e o crédito do mapa abre fechado. As abas rolam de lado com esmaecido na borda. O login empilha (faixa azul curta com o link do APK e o formulário embaixo); painéis e gavetas ocupam a largura toda; telas lado a lado empilham (a fila da revisão vira uma faixa que rola de lado); diálogos ficam a 16 da borda; o resumo do mapa e os indicadores do backoffice viram grade 2x2; margens laterais de 16. Texto só para leitor de tela fica ancorado no pai (`position: relative`); solto, ele alarga a página.

- **Escala densa** (só no painel; o app continua com 56/raio 16): corpo 14 (dominante), metadados e ajudas 13, selos e protocolos 12, rótulos 15/600, itens de menu 15. Títulos de página Lexend 22/600; de painel e diálogo 20/600 ("Relatos desta ocorrência" 16); login 28. Botões 40 (raio 20), ação de linha 32, botões do painel da ocorrência 48/44; campos 40 (raio 8), no login 48 (raio 10). Peso 700 só em contadores, cabeçalhos de tabela, selos, grupos do menu e números dos pinos.
- **Menu lateral** (256): grupos em caixa alta 12/700, item 44 com raio 12 (ativo `primary-soft` com texto `primary`). Contador do item: pílula raio 10, texto branco 13/700, some quando é zero. Embaixo, a caixa do usuário com as iniciais, o papel (`Gestor · {postos}` ou `Admin da prefeitura`) e `Sair` (`log-out`) sem confirmação.
- **Tabela** (triagem): o Local, a informação principal, fica com o que sobra (as fixas cabem no conteúdo delas) e mostra até 2 linhas com o endereço completo no `title`; células com respiro vertical de 10; contêiner raio 12 com borda `border`; cabeçalho fundo `bg`, texto 13/700 `text-secondary`; linhas com divisória `border`; linha aberta na gaveta com contorno `primary` de 2 (por dentro, `outline-offset: -2px`) e `aria-current`, para não se confundir com a marcada para o lote, que fica só com o fundo `primary-soft`; ação de linha `Abrir` em contorno `primary`. Selo de sugestão `+N parecida(s)` em `warning-soft` com `merge`.
- **Relógio único e regra de atraso** (`currentDueAtSql` na API, `ui/late-band.ts` e `LateText` no painel): todo o painel usa o **prazo atual** da ocorrência, que é o prazo da etapa em que ela está, configurado no fluxo ("Prazo da etapa"). Na etapa de campo com atividade, vale a data combinada com a equipe ao atribuir, cujo padrão é o prazo configurado na etapa de campo. Triagem, mapa, resumo, Fila do posto, Em atendimento e a gaveta leem o mesmo valor; sem prazo na etapa, "Sem prazo". O texto é sempre o mesmo (`deadlineTag`: "Atrasada há N dias", "Vence em N dias"). Atrasada leva sempre o `alarm-clock` âmbar. O texto fica `warning` 600 (âmbar forte) no **atraso grave**, mais de 7 dias além do prazo (`SEVERE_LATE_DAYS`), e nas "Mais atrasada"; no **atraso leve**, até 7 dias, o texto fica neutro (`text-primary` 500) e a etiqueta da gaveta, `subtle`. Assim, quando quase tudo está atrasado, o âmbar forte volta a separar o que é grave. Resumo e pinos do mapa seguem âmbar para toda atrasada. O vermelho fica para ação destrutiva. Em cada fila com mais de 3 itens, as 3 que mais passaram do prazo (`WORST_COUNT`, `queueBands`) ganham, além disso, o marcador "Mais atrasada" (`primary-soft`, seta para cima, sempre na linha de baixo do prazo), que é texto, não outra cor. Para leitor de tela o prazo vira uma frase só, "Atrasada há N dias (entre as mais atrasadas desta lista)", e o marcador visual fica `aria-hidden`; sem `title`, que o toque e o teclado não mostram. Entram grupos inteiros de mesmo atraso em dias de calendário, do maior para o menor, enquanto o total couber em 3: um grupo que não cabe inteiro não entra (com 46 dias e nove de 45, só a de 46 leva; com cinco empatadas no topo, nenhuma). Assim ninguém ganha ou perde o marcador por horas que não aparecem na etiqueta, e empates em lote não marcam a lista inteira. O marcador é relativo à lista aberta, por isso o nome não é "Prioridade". Numa fila de até 3, ou com todas empatadas, ninguém leva, porque marcar todas não separa nada; todas levam `alarm-clock` e "(atrasada)" para leitor de tela. Na Revisão e nos Impedimentos o cartão mostra o prazo com a mesma regra, e a espera (`hourglass`, "aguardando"/"parada há" para leitor de tela) fica neutra. Na Fila do posto, a célula de prazo traz o prazo e, embaixo, o tempo na etapa; a da etapa, o nome e, embaixo, o tipo e a equipe, em texto (sem selos). O apoio das filas resume o atraso (`8 atrasadas, a mais atrasada há 10 dias`), com a mesma conta de dias de calendário da etiqueta (`lateDaysText`), para o resumo bater com a primeira linha. Na gaveta, o status vai sem tempo e o prazo fica numa etiqueta própria. A W3 (5b) usa `warning` para espera antiga.
- **Pinos do mapa**: círculo com borda branca 3; o ponto sozinho mostra o número de relatos e o **grupo** (MapLibre, raio 50, até o zoom 16) mostra quantas **ocorrências** junta (o mesmo que o resumo conta), com um anel de fora na cor do prazo para se distinguir. Na primeira carga o mapa enquadra as ocorrências (não a cidade inteira), com folga do lado da legenda; filtros não reenquadram. "Ver em lista (N)", no canto de cima à direita, abre a lista das ocorrências do mapa (mais atrasadas primeiro: categoria, endereço, status, relatos e prazo), o caminho de quem usa teclado ou leitor de tela, já que os pinos ficam no canvas. Cor pela pior situação de prazo do ponto ou do grupo (`DEADLINE_PIN_COLORS`): cinza sem prazo, `success` no prazo, `brand-yellow` (número escuro) vencendo em até 2 dias, `warning` atrasada; a legenda explica as cores. Tamanho de 32 (1 relato) a 64 (acima de 15). Selecionado: borda branca 4 e brilho `#1557B0` translúcido. Legenda e controle de zoom por cima do mapa. Estilo `https://tiles.openfreemap.org/styles/liberty`, o mesmo do app.
- **Painel da ocorrência** (440 à direita; nas quatro listas, Minha fila, Triagem, Em atendimento e Todos os relatos, do tablet para cima, a mesma peça como gaveta **ao lado** da lista (`OccurrenceDrawer beside`), e a lista passa a cartões enquanto ela está aberta (`DataTable cards`; na fila e na Triagem, `cards` na moldura da tabela): por cima, ela cobria o Prazo e o Status em toda largura, e empurrada sem cartões as colunas se espremiam. No cartão, o que o tablet punha embaixo do título não se repete (Relatos e Secretaria vão na linha do protocolo com nome, "1 relato · Secretaria: Obras"; a equipe aparece uma vez), e o cartão já aberto não mostra "Abrir" (na fila e na Triagem o botão só some da vista, porque o foco volta a ele no Esc). De 1280 para cima, a lista ao lado não vira cartão: fica uma **tabela compacta** (~7 linhas à vista) com Ocorrência, Prazo e a ação, e a coluna que couber (Atividade em Em atendimento só a partir de 1440, Etapa na fila só a partir de 1440, Status em Todos os relatos); na `DataTable`, a coluna diz se fica (`beside`, ou `'wide'` só de 1440 para cima) e as larguras se refazem só com as que ficam (`--col-w-beside`), e na Triagem e na fila o Local some e o endereço vai embaixo do título. Abaixo de 1280, cartões; a 820 o cartão da Triagem fica sem o quadrado da categoria. J/K e a seleção em lote seguem iguais (J/K valem também com o foco numa caixa de seleção; só campos de texto bloqueiam, `isTyping`): cabeçalho com o quadrado da categoria 44, endereço e etiquetas; relatos com caixa 22 e miniatura 52 (sem foto: ícone `image` sobre `#CBD5E1`); depois deles, o cartão de sugestão âmbar com `Juntar a esta ocorrência` e `É outro problema`, e só então o andamento no workflow (os relatos são o que o gestor lê para decidir); rodapé fixo com as ações. A gaveta recebe o foco ao abrir e o devolve a quem abriu ao fechar. Num impedimento, o rodapé da gaveta não repete as opções: mostra "{equipe} registrou um impedimento" e "Decidir o próximo passo", que abre a atividade na aba Impedimentos (uma interface só para essa decisão).
- **Diálogo**: `role="dialog"` com `aria-modal`, 560 de largura, raio 20, sombra `#0F172A40` e escurecimento `#0F172A80` (exceções às "sem sombras"). Cabeçalho com título, apoio e Fechar 36; rodapé fundo `bg` com o efeito da ação à esquerda e Cancelar/Confirmar à direita (destrutivo em `danger`). `Esc` e o `x` fecham; o foco vai para o primeiro campo e volta a quem abriu.
- **Aviso (toast)**: embaixo, no centro; fundo `text-primary`, texto branco 14/600, raio 12, padding 12/20, por 4 s; `role="status"`. Um aviso novo troca o anterior. Com ação (`Desfazer`), o botão fica em `brand-green-on-blue` e uma barra do mesmo verde mostra o tempo que resta; o tempo para com o mouse ou o foco no aviso.
- **Relatos na gaveta (triagem)**: com mais de um relato, cada um traz a caixa marcada e, sob o título, o apoio "Todos entram juntos. Desmarque o relato que for outro problema para separá-lo."; com um relato só não há caixa nem apoio.
- **Seleção em lote** (Triagem): caixa `Checkbox` (22, área de 44, estado parcial no "selecionar todas") antes do ícone da ocorrência; marcar não abre a gaveta. Com seleção, uma barra presa embaixo da lista diz "N selecionadas · posto X" com `Limpar` e a ação, que diz quantas atribui ("Atribuir a selecionada", "Atribuir as 2 selecionadas"). No celular, o cartão da Triagem leva Relatos e Secretaria na linha do protocolo, com nome. Atribuir em lote junta só ocorrências do mesmo posto (as equipes são dele); misturando postos, a barra explica e o botão fica desativado. O diálogo não marca equipe sugerida nem mostra a distância da base (valeriam para uma ocorrência só), usa o mesmo prazo e as mesmas instruções para todas e lista as que têm relato parecido (protocolo e endereço), com "Tirar esta(s) da seleção". Vai com `Desfazer` (a seleção volta); no fim, um aviso conta as atribuídas, as que já tinham saído da triagem e as que falharam (essas ficam na fila).
- **Botão desativado**: estado próprio, não opacidade; fundo `bg`, borda `border` e texto `text-secondary` (7:1), sem a cor da variante. O motivo vem escrito ao lado quando não é óbvio, ligado por `aria-describedby` ao botão **e ao campo** que resolve (o botão desativado não recebe foco, então o leitor de tela ouve o motivo no campo).
- **Efeito antes de preencher**: toda ação que muda quem fica com a atividade ou o que o cidadão vê diz o efeito no rodapé desde que é escolhida, antes de a pessoa escrever (diálogo de recusa, opções dos Impedimentos). O que falta fica sob o campo; o rodapé fica com o efeito, numa região `aria-live` que anuncia a troca de opção. O efeito lê como texto principal (14, `text-primary`, um estilo só: `ui/Effect.module.css`), porque é o que decide; o cinza `text-secondary` fica para a ajuda dos campos. O que falta (`MissingNote`) tem marca própria: ícone `circle-alert` 14 e `warning` 14/500, para não ser lido como ajuda, sem o vermelho de erro. No rodapé das páginas (Revisão, Impedimentos), o mesmo aviso é um atalho (`MissingLink`, sublinhado) que leva ao campo que resolve. O motivo de não haver equipe para escolher lê como texto principal, não como ajuda. Equipe sem agente ativo é dita uma vez por extenso, no efeito ("fica com a atividade, mas ela só chega quando um agente entrar no app"); no grupo fica só o selo "Sem agente ativo" e o botão diz "mesmo assim". Sem equipe para escolher (falha ao carregar, posto sem equipe), o motivo e a saída ficam no grupo ("Tentar de novo", link para Equipes e agentes) e o rodapé diz só a consequência ("Não dá para atribuir."); o botão lê os dois. Nas frases, o nome da equipe leva artigo (`withTeam`: "da Equipe…", "pela…", "à…"; nome sem "Equipe" vira "da equipe Norte"), e o cidadão concorda com a contagem de relatos ("o cidadão vê", "os cidadãos veem"). Rótulos e avisos fixos usam a forma neutra "quem relatou" ("Motivo para quem relatou", "Quem relatou vê:"), que serve para um ou vários.
- **Link de pulo**: "Pular para o conteúdo" é o primeiro Tab do painel e do backoffice (`SkipLink`) e leva o foco ao conteúdo (`#conteudo`, o `<main>` do painel).
- **Decisão pública num caminho só**: o que chega ao cidadão é decidido na tela própria, nunca por atalho na gaveta. Impedimento e serviço concluído levam a gaveta à aba (`Decidir o próximo passo`, `Revisar o serviço`). No Impedimento, o botão do rodapé diz o passo escolhido ("Reatribuir à Equipe Sul", "Reagendar para 10 jan", "Recusar ocorrência" em `danger`; com a opção ainda incompleta, só o nome do passo), e recusar abre a confirmação ("Recusar ocorrência", com as mesmas frases do diálogo) com o motivo que o cidadão recebe. Nas transições da gaveta, o botão principal é a primeira que avança, não a primeira da lista. Recusar tem um contrato só: qualquer transição cujo destino o cidadão vê como "Recusada" (`toPublicStatus`) abre o mesmo diálogo da triagem ("Recusar ocorrência", contexto no subtítulo, "Motivo para quem relatou", efeito no rodapé terminando em "Não dá para desfazer.", botão `danger` "Recusar e avisar", o mesmo rótulo da confirmação dos Impedimentos). Na Revisão, o efeito diz que o serviço registrado não é publicado e, com texto escrito, que ele é descartado. Na triagem, recusar é decisão comum (`danger-outline`); depois de atribuída é exceção: vai por último, em `danger-text` (sem caixa, 44 de altura), abaixo de Reatribuir e Mudar prazo. Na Revisão, `Recusar` (`danger-text`) fica no canto esquerdo do rodapé, longe de Devolver e Publicar, e abre o mesmo diálogo; empilhado, vai numa linha só dele, acima das ações (a mesma ordem do Tab: aviso, Recusar, Devolver, Publicar). Toda saída que a lista de etapas anuncia tem botão no painel. Relatos cancelados pelo cidadão aparecem na gaveta em "Cancelados pelo cidadão" (fundo `bg`, com as datas), fora da contagem e das ações.
- **Desfazer ou confirmar**: ação que dá para segurar alguns segundos sem prejuízo (juntar relatos, ligar ou desligar uma categoria no app) vai com `Desfazer` por 8 s (`UNDO_WINDOW_MS`) e só então chega à API. Ação pública ou que muda a configuração de uma cidade (publicar para os cidadãos, publicar ou descartar versão de workflow) pede confirmação, que mostra o que vai sair (o texto e as fotos, ou quantas ocorrências seguem na versão antiga).
- **Fila mestre-detalhe** (W3 e W4, 5b): lista de 360 à esquerda e detalhe no resto; cartão da fila com borda `border` (aberto: borda `primary` e fundo `primary-soft`); a URL guarda o item (`?atividade=`). Espera em `text-secondary` 13/500; a partir de 24 h (`REVIEW_LATE_HOURS`) em `warning` 700 com `hourglass`. Rodapé fixo do detalhe com a ação secundária em contorno e a principal em `primary`. Opções do "Próximo passo" (W4) vêm do fluxo da ocorrência, na ordem dele: reatribuir, reagendar e recusar têm cartão próprio; outras transições do impedimento (ex.: "Devolver para triagem") entram num cartão genérico com os campos que exigem (comentário, motivo); sem fluxo, as três de sempre. São cartões com botão de rádio; a marcada ganha borda `primary` 2 e fundo `primary-soft`, e seus campos abrem dentro dela. Na Revisão (W3), o "Texto para quem relatou" começa vazio (o relato do agente é interno); "Usar o relato do agente" copia o relato para revisar. O detalhe sempre mostra **o que os cidadãos relataram** (texto em até 3 linhas, protocolo e data, e a foto ou um quadro "sem foto"), para comparar o antes com o serviço; sem foto do serviço, um aviso `warning-soft` diz que quem relatou não vai ver o resultado e oferece "Devolver: tirar novas fotos", que abre o diálogo com esse motivo já marcado.
- **`DataTable`** (tabelas novas do 5b; a da triagem fica como está): larguras do desenho repartidas em proporção (a tabela ocupa a largura disponível e só rola de lado abaixo de 70% da soma), cabeçalho 44 com fundo `bg` e 13/700 `text-secondary`, linha 64 com divisória `border`, linha clicável também por teclado (Enter), contêiner raio 12 sem `overflow` (o menu `⋯` da última linha sai da tabela). A coluna do `⋯` é presa à direita (`stickyEnd`): quando a tabela rola de lado, a ação da linha continua à vista. Na tabela de agentes, celular e e-mail dividem uma coluna, "Contato".
- **`RowMenu`**: botão `ellipsis` 36 com `aria-label` `Ações de {nome}` que abre uma lista `role="menu"` (raio 12, borda `border`, sombra leve); itens 15, `danger` para destrutivos; setas navegam, `Esc` e o clique fora fecham.
- **`Switch`**: chave 44x24, ligada em `primary`; sempre com nome acessível (`Mostrar {categoria} no app`).
- **Abas** (W6 e W7): texto 15, aba ativa com `primary` e linha de 2 embaixo; uma página com duas abas mantém o título e o subtítulo.
- **Mapa da base** (diálogo da equipe): mapa 512x220 com o estilo do mapa principal; clique marca o ponto e `Remover ponto` limpa; abre no ponto atual ou no limite da prefeitura.
- **Selos de situação**: `Ativo` (`success-soft`, `circle-check`), `Convidado` (`border`, `mail`), `Desativado` (`border`, `circle-off`, texto `text-secondary`); papel `Admin` (fundo `text-primary`, texto branco) e `Gestor` (fundo `bg`).
- **Menu escuro do backoffice** (256, componente `mQMT4` do Pencil): fundo `--sidebar-dark-bg` (o `text-primary`), item ativo `--sidebar-dark-active` `#1E293B`, divisórias `--sidebar-dark-border` `#334155`, texto secundário `--sidebar-dark-muted` `#94A3B8` e ícones `--sidebar-dark-icon` `#CBD5E1`. Itens `Prefeituras`, `Interesse por cidade`, `Equipe Alô Cidadão` e `Auditoria`; embaixo, as iniciais, o nome, o papel (`Admin · Alô Cidadão` ou `Suporte · Alô Cidadão`) e `Sair` (`log-out`, `aria-label` `Sair`).
- **Cartão de indicador** (`StatCard`, P1 e P3): borda `border`, raio 12, rótulo 13, número Lexend grande e apoio 13 `text-secondary`. Variante de alerta: borda `warning` e apoio em `--warning-strong`.
- **Faixa do modo suporte**: altura 44, fundo escuro do menu, texto branco 14 (`Você está na {prefeitura} como equipe Alô Cidadão · suas ações ficam registradas na auditoria`) e botão `Sair da prefeitura` à direita; fica acima do painel inteiro, e na caixa do usuário do painel aparece `Equipe Alô Cidadão` sem `Sair`.
- **Selos de status da prefeitura**: `Ativa` (`success-soft`), `Em implantação` (`primary-soft`) e `Suspensa` (fundo `border`, texto `text-secondary`). Na tabela da P1 a coluna de ação tem 104 de largura, para o `Abrir` não quebrar, e a de alertas 250.
- **Cor dos status** (`ui/status-tone.ts`): neutro (`muted`) enquanto espera a prefeitura ou quando encerrou sem serviço (na triagem, recusada, cancelada, juntada); `primary` em atendimento; `warning` aguardando o cidadão confirmar; `success` concluída. A mesma regra em toda lista e busca.
- **Números do resumo do mapa**: Lexend 28/600 com algarismos tabulares. Âmbar e vermelho só quando há o que vencer; zero fica em `text-secondary` (zero não é alarme). O mapa e "Todos os relatos" abrem em "todo o período", para os números baterem com as filas; o período continua como filtro. "Vencem em 2 dias" e "Atrasadas" contam triagem e atendimento, pelo prazo atual.
- **Fila vazia** (`EmptyQueue`): círculo `brand-green` 56 com `circle-check` branco, "Tudo em dia" (Lexend 20) e a frase do que está vazio; embaixo, as outras filas que ainda têm trabalho, com o mesmo número do menu, como links de 48. O verde da marca aparece no painel só para dizer que o ciclo fechou.
- **Foco visível**: contorno `primary` 2 em todo elemento focável; todo botão só com ícone tem `aria-label` e todo campo tem `label`.

## Vocabulário do painel

Uma palavra para cada coisa, em todas as telas do painel e do backoffice. O app do cidadão continua falando em "solicitação".

| Termo               | O que é                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Não usar                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **Ocorrência**      | O problema no mapa, que agrupa os envios dos cidadãos sobre o mesmo lugar. É o que se tria, atribui, recusa e acompanha                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ponto, solicitação (para o agrupamento) |
| **Relato**          | Cada envio de um cidadão, com protocolo, foto e observação. Uma ocorrência tem um ou mais relatos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | solicitação (dentro do painel)          |
| **Posto**           | Unidade da prefeitura que recebe e trata ocorrências (decisão em `docs/workflow-de-postos.md`). No código ainda é `department`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | setor                                   |
| **Atividade**       | O serviço que uma equipe executa em campo para uma ocorrência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | ordem de serviço                        |
| **Na triagem**      | Status da ocorrência que espera análise. O menu chama a fila de `Triagem`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | aberta                                  |
| **Juntar**          | Passar os relatos de uma ocorrência parecida para esta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | agrupar, mesclar                        |
| **Minha fila**      | As filas do gestor, numa entrada só, com abas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | fila do posto (no menu)                 |
| **Fluxo**           | O caminho de etapas da ocorrência, para o gestor ("Ver etapas do fluxo": lista das etapas com "Você está aqui" e para onde pode ir; o desenho em grafo fica só no editor do backoffice). No backoffice, para a equipe interna, continua "workflow"                                                                                                                                                                                                                                                                                                                                                                                                      | workflow (no painel)                    |
| **Prazo**           | Dias que uma etapa ou atividade tem para terminar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | SLA                                     |
| **Prazo combinado** | A data que a equipe tem para a atividade, escolhida ao atribuir ("Prazo combinado") ou trocada ao reatribuir, reagendar ou mudar o prazo ("Novo prazo combinado"). Enquanto a data é a sugerida, a ajuda diz "Sugerido pelo prazo da etapa, contado a partir de hoje." (`suggestedDueHelp`). Na gaveta, o cartão Atividade mostra a data e, vencida, "· venceu há N dias" em `warning` 600 (`expiredText`, a conta da etiqueta), porque o cabeçalho mostra o prazo da etapa, que pode não ser este; impedida, a data é a que a equipe tinha e fica sem o "venceu". O subtítulo do Mudar prazo diz o mesmo ("prazo combinado 4 nov · venceu há 50 dias") | prazo interno, novo prazo               |
| **Em aberto**       | Conta do backoffice que soma tudo o que não terminou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | abertas                                 |

Os avisos do sino do painel seguem a mesma regra: "Ocorrência 2026-000024: chegou na triagem", "Relato 2026-000031: contestado pelo cidadão" (`packages/shared/src/notifications.ts`); os push do cidadão continuam com "Solicitação". "Solicitação" aparece no painel só quando a frase fala do lado do cidadão ("O que o cidadão pode escolher ao registrar uma solicitação"). A coluna de status da lista de relatos se chama `Status para o cidadão`, porque mostra o status que o cidadão vê no app.

**Minha fila** é a entrada única das filas no menu, com um selo só: o total da aba `Todas` (a fila dos postos da pessoa, pelo posto da etapa atual do workflow). Dentro dela, abas `Todas · Triagem · Revisão · Impedimentos` (`shell/queue-tabs.ts`), cada uma com seu número; as rotas `/fila`, `/triagem`, `/revisao` e `/impedimentos` continuam valendo e o item do menu fica ativo nas quatro. Triagem, revisão e impedimentos escolhem pelo posto da categoria, por isso o apoio delas diz "nas categorias dos seus postos" e os números não somam exatamente o de `Todas`. A aba `Todas` abre no posto com mais ocorrências, mostra o total de cada posto no filtro (`Obras · 13`) e diz a parte dele no apoio (`13 de 15 ocorrências dos seus postos`). A ação de linha é `Abrir` em todas as abas, e `J`, `K` e `Esc` valem em todas.

## Padrões de interação

- **Uma ação principal por tela**, no rodapé fixo, ao alcance do polegar.
- Rótulo visível acima de todo campo; placeholder só como exemplo. Campos obrigatórios marcados com "obrigatório", opcionais com "opcional".
- Botão de envio mostra carregando e fica desativado durante o envio; sem rede, a solicitação vai para a fila e a tela diz isso.
- Fechar uma tela com dados preenchidos pede confirmação. Nos diálogos: `dirty` no `Dialog` e `DialogCancelButton` no rodapé; com texto digitado, Esc, o `x` e Cancelar trocam o rodapé por "Descartar o que você escreveu?" (foco em "Continuar escrevendo"; Esc volta ao campo).
- Animações de 150–300 ms, só para dar continuidade; respeitar "reduzir movimento".
- Leitores de tela: todo ícone tocável tem `accessibilityLabel` (ex.: "Remover foto").
