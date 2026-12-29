import { TopBar } from '../ui/TopBar';
import own from './HowItWorksPage.module.css';
import styles from './TenantProfilePage.module.css';

interface Term {
  term: string;
  text: string;
}

/**
 * As palavras do painel, numa ordem que segue o caminho de uma ocorrência. O mesmo vocabulário de
 * `docs/design-system.md` (Vocabulário do painel), escrito para quem atende.
 */
const TERMS: Term[] = [
  {
    term: 'Ocorrência',
    text: 'O problema num lugar do mapa. Junta os relatos dos cidadãos sobre o mesmo ponto. É o que se tria, atribui e acompanha.',
  },
  {
    term: 'Relato',
    text: 'Cada envio de um cidadão, com protocolo, foto e observação. Uma ocorrência tem um ou mais relatos.',
  },
  {
    term: 'Triagem',
    text: 'Onde chegam as ocorrências novas, para decidir: atribuir a uma equipe, juntar com outra parecida ou recusar.',
  },
  {
    term: 'Juntar',
    text: 'Passar os relatos de uma ocorrência parecida para esta. O raio para juntar é a distância em que o painel sugere ocorrências parecidas da mesma atividade.',
  },
  {
    term: 'Secretaria',
    text: 'A parte da prefeitura que cuida de cada atividade (Obras, Limpeza Urbana…). Você vê as ocorrências das secretarias marcadas na sua conta.',
  },
  {
    term: 'Fluxo e etapa',
    text: 'O fluxo é o caminho que a ocorrência faz até terminar; cada passo é uma etapa (Triagem, Execução, Revisão…). "Ver etapas do fluxo", na ocorrência, mostra onde ela está e para onde pode ir.',
  },
  {
    term: 'Onde está',
    text: 'De quem é a vez na etapa: "Com a secretaria" (alguém da secretaria analisa ou confere), "Em campo" (a equipe faz o serviço), "Com o cidadão" (espera uma resposta dele) ou "Encerrada".',
  },
  {
    term: 'Atividade',
    text: 'O serviço que uma equipe faz em campo para a ocorrência. O agente recebe no app.',
  },
  {
    term: 'Prazo e prazo combinado',
    text: 'O prazo é quanto tempo a etapa tem. O prazo combinado é a data que a equipe tem para a atividade, escolhida ao atribuir e trocada ao reagendar ou mudar o prazo.',
  },
  {
    term: 'Revisão',
    text: 'Depois do serviço, você confere as fotos e escreve o que o cidadão vai ler antes de publicar.',
  },
  {
    term: 'Impedimento',
    text: 'Quando a equipe não consegue terminar (falta material, local fechado…). Você decide o próximo passo: reagendar, reatribuir ou outro caminho.',
  },
  {
    term: 'Concessionária',
    text: 'Quando o serviço é de uma empresa de fora (energia, água). A ocorrência fica em "Pendente da concessionária" até a resposta.',
  },
  {
    term: 'Roteiro e parada',
    text: 'Um roteiro junta atividades da mesma equipe para fazer na mesma saída; cada uma é uma parada, numa ordem.',
  },
];

/** "Como funciona": o vocabulário do painel, para quem chega (A314). */
export function HowItWorksPage() {
  return (
    <div className={styles.page}>
      <TopBar
        title="Como funciona"
        subtitle="As palavras do painel, no caminho de uma ocorrência."
      />
      <div className={styles.area}>
        <section className={styles.card} aria-label="Vocabulário do painel">
          <dl className={own.list}>
            {TERMS.map((item) => (
              <div key={item.term} className={own.item}>
                <dt className={own.term}>{item.term}</dt>
                <dd className={own.text}>{item.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
