import { ApiError } from '@alocidadao/api-client';
import type { TeamOptionsResponse } from '@alocidadao/shared';
import { useEffect, useId, useRef, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../ui/Button';
import { useDialogLeave } from '../ui/dialog-context';
import { NETWORK_ERROR_MESSAGE } from '../auth/login-errors';
import { TEAMS_FAILED } from './effect-text';
import styles from './AssignDialog.module.css';
import { byAvailability, hasActiveAgent, teamMeta } from './team-meta';
import { CardMeta } from '../ui/CardMeta';
import { MissingNote } from '../ui/MissingNote';

export interface TeamOptionsProps {
  data: TeamOptionsResponse | undefined;
  error: unknown;
  teamId: string | null;
  onChange: (teamId: string) => void;
  /**
   * Uma ocorrência só: marca a equipe sugerida (a mais próxima) e mostra a distância da base.
   * Em lote, as duas coisas valeriam só para uma delas e ficam de fora.
   */
  singleOccurrence: boolean;
  /** Escolha opcional (a atividade atual segue sem ela): a marca diz "opcional". */
  optional?: boolean;
  /** Id do motivo de não haver equipe (falha ou posto vazio): o botão de confirmar lê. */
  reasonId?: string;
  /** Buscar as equipes de novo, quando a busca falhou. */
  onRetry?: () => void;
  /** Reatribuindo: a equipe atual já saiu da lista, então falta "outra". */
  other?: boolean;
  /** O que falta na escolha da equipe (lido também no grupo). */
  missing?: { id: string; text: string | null };
}

/** Equipes do posto para atribuir, em botões de opção, com o aviso de equipe sem agente. */
export function TeamOptions({
  data,
  error,
  teamId,
  onChange,
  singleOccurrence,
  optional,
  onRetry,
  other,
  reasonId,
  missing,
}: TeamOptionsProps) {
  const labelId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  useFocusWhenLoaded(groupRef, Boolean(data?.items.length));
  // Pré-marcação (equipe única inclusive) vem de `defaultTeamId` e só vale para equipe com
  // agente ativo: a sem agente nunca vem marcada, a pessoa toca nela sabendo que ninguém recebe.
  return (
    <div
      ref={groupRef}
      className={styles.field}
      role="radiogroup"
      aria-labelledby={labelId}
      aria-describedby={missing?.text ? missing.id : undefined}
    >
      <div className={styles.labelRow}>
        <span id={labelId} className={styles.label}>
          Equipe
        </span>
        <span className={styles.hint}>{optional ? 'opcional' : 'obrigatório'}</span>
      </div>
      {error && !data ? <TeamsLoadError id={reasonId} error={error} onRetry={onRetry} /> : null}
      {data && data.items.length === 0 ? (
        <NoTeams id={reasonId} departmentName={data.departmentName} other={other} />
      ) : null}
      <ul className={styles.teams}>
        {byAvailability(data?.items ?? []).map((team) => {
          const selected = team.id === teamId;
          const idle = !hasActiveAgent(team);
          return (
            <li key={team.id}>
              <label className={`${styles.team} ${selected ? styles.teamSelected : ''}`}>
                <input
                  type="radio"
                  name="team"
                  className={styles.radio}
                  checked={selected}
                  onChange={() => onChange(team.id)}
                />
                <span className={styles.teamText}>
                  {/* O selo segue o nome e desce para baixo dele quando falta espaço. */}
                  <span className={styles.teamNameRow}>
                    <span className={styles.teamName}>{team.name}</span>
                    {idle ? (
                      <span className={styles.badgeIdle}>Sem agente ativo</span>
                    ) : singleOccurrence && team.id === data?.suggestedTeamId ? (
                      <span className={styles.badge}>Sugerida: mais próxima</span>
                    ) : null}
                  </span>
                  {/* Cada parte inteira: "base a 5 km" não se parte no celular. */}
                  <span className={styles.teamMeta}>
                    <CardMeta items={teamMeta(team, singleOccurrence).split(' · ')} />
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {/* Falta escolher (nunca é uma escolha errada): o próximo passo, em cinza. */}
      {missing?.text ? <MissingNote id={missing.id} text={missing.text} quiet /> : null}
    </div>
  );
}

/** A busca das equipes falhou: a mensagem e a saída, no lugar da lista. */
export function TeamsLoadError({
  id,
  error,
  onRetry,
}: {
  id?: string;
  error: unknown;
  onRetry?: () => void;
}) {
  return (
    <div className={styles.loadError} role="alert">
      {/* Uma leitura que falhou: "não carregaram" (não "concluir"); sem rede, diz isso. */}
      <p id={id} className={styles.message}>
        {error instanceof ApiError ? TEAMS_FAILED : NETWORK_ERROR_MESSAGE}
      </p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Tentar de novo
        </Button>
      ) : null}
    </div>
  );
}

/** O posto não tem (outra) equipe: o caminho para cadastrar, como link. */
export function NoTeams({
  id,
  departmentName,
  other,
}: {
  id?: string;
  departmentName: string;
  other?: boolean;
}) {
  // Dentro de um diálogo, o link passa pela pergunta de descarte: o que já foi escrito não se
  // perde sem aviso.
  const leave = useDialogLeave();
  const navigate = useNavigate();
  return (
    <p id={id} className={styles.message}>
      {other ? 'Nenhuma outra equipe' : 'Nenhuma equipe'} na secretaria “{departmentName}”. Cadastre
      uma em{' '}
      <Link
        to="/equipes"
        className={styles.inlineLink}
        onClick={(event) => {
          if (!leave) return;
          event.preventDefault();
          leave(() => void navigate('/equipes'));
        }}
      >
        Equipes e agentes
      </Link>
      .
    </p>
  );
}

/**
 * Num diálogo, o foco inicial cai no primeiro campo antes de as equipes chegarem (o prazo).
 * Quando elas chegam e a pessoa ainda não mexeu em nada, o foco vai para a equipe marcada (ou
 * a primeira): é a escolha obrigatória. Fora de diálogo, ou depois de interagir, não mexe.
 */
function useFocusWhenLoaded(groupRef: RefObject<HTMLDivElement | null>, loaded: boolean) {
  const touched = useRef(false);
  const done = useRef(false);
  useEffect(() => {
    const dialog = groupRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const mark = () => {
      touched.current = true;
    };
    dialog.addEventListener('keydown', mark);
    dialog.addEventListener('pointerdown', mark);
    return () => {
      dialog.removeEventListener('keydown', mark);
      dialog.removeEventListener('pointerdown', mark);
    };
  }, [groupRef]);
  useEffect(() => {
    if (!loaded || done.current) return;
    done.current = true;
    const group = groupRef.current;
    const dialog = group?.closest('[role="dialog"]');
    if (!group || !dialog || touched.current) return;
    if (!(document.activeElement instanceof Node) || !dialog.contains(document.activeElement))
      return;
    (
      group.querySelector<HTMLInputElement>('input[type="radio"]:checked') ??
      group.querySelector<HTMLInputElement>('input[type="radio"]')
    )?.focus();
  }, [loaded, groupRef]);
}
