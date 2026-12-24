// Ponto de entrada do app (#22). A tarefa de envio em segundo plano precisa estar definida antes
// de tudo: quando o Android abre o JS só para ela, sem nenhuma tela, as rotas (e o `_layout`)
// não são lidas, e uma tarefa sem definição é cancelada pela própria biblioteca.
/* oxlint-disable import/no-unassigned-import -- os dois imports existem pelo efeito */
import './src/offline/background-sync';
import 'expo-router/entry';
