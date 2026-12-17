import { ApiError } from '@alocidadao/api-client';
import type { TeamOptionsResponse } from '@alocidadao/shared';
import { TriangleAlert } from 'lucide-react';
import { useId } from 'react';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import styles from './AssignDialog.module.css';
import { byAvailability, hasActiveAgent, teamMeta } from './team-meta';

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
}

/** Equipes do posto para atribuir, em botões de opção, com o aviso de equipe sem agente. */
export function TeamOptions({ data, error, teamId, onChange, singleOccurrence }: TeamOptionsProps) {
  const labelId = useId();
  const selectedTeam = data?.items.find((team) => team.id === teamId);
  return (
    <div className={styles.field} role="radiogroup" aria-labelledby={labelId}>
      <div className={styles.labelRow}>
        <span id={labelId} className={styles.label}>
          Equipe
        </span>
        <span className={styles.hint}>obrigatório</span>
      </div>
      {error ? (
        <p className={styles.message} role="alert">
          {error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE}
        </p>
      ) : null}
      {data && data.items.length === 0 ? (
        <p className={styles.message}>
          Nenhuma equipe do posto {data.departmentName}. Cadastre uma em Equipes e agentes.
        </p>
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
                  <span className={styles.teamMeta}>{teamMeta(team, singleOccurrence)}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {selectedTeam && selectedTeam.activeAgentCount === 0 ? (
        <p className={styles.noAgents} role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          Esta equipe não tem agente ativo: ninguém recebe a atividade até um agente entrar no app.
        </p>
      ) : null}
    </div>
  );
}
