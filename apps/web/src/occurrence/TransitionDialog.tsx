import {
  TRANSITION_COMMENT_MAX,
  type AvailableWorkflowTransition,
  type OccurrenceDetail,
  type WorkflowTransitionBody,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../api';
import { addDays, suggestedDueHelp, todayInSaoPaulo } from '../format/due-date';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { useNow } from '../format/use-now';
import { DueDateField } from './DueDateField';
import { photoMissing, photoState, type PhotoItem } from './photo-upload';
import { PhotoPicker } from './PhotoPicker';
import { defaultTeamId, hasActiveAgent } from './team-meta';
import { withTeam } from '../format/team';
import { CopyInstructionsButton } from './CopyInstructionsButton';
import { TeamOptions } from './TeamOptions';
import { TextField, TransitionTextFields } from './TransitionTextFields';
import {
  EMPTY_TRANSITION_TEXTS,
  transitionCitizensRead,
  transitionTextBody,
  transitionTextMissing,
  type TransitionTexts,
} from './transition-text';
import {
  MISSING_DUE,
  MISSING_TEAM,
  activityContinues,
  publicStatusOf,
  teamsUnavailable,
  transitionEffect,
} from './effect-text';
import effectStyles from '../ui/Effect.module.css';

export interface TransitionDialogProps {
  detail: OccurrenceDetail;
  transition: AvailableWorkflowTransition;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (body: WorkflowTransitionBody) => void;
  /** Instruções já escritas ao abrir (a reclamação da contestação, J01); editáveis. */
  suggestedInstructions?: string;
}

function reportsLabel(count: number): string {
  return count === 1 ? '1 relato' : `${count} relatos`;
}

/**
 * Diálogo das transições do fluxo: pede só os campos que a transição exige, com as mesmas
 * peças do Atribuir (equipes em cartões, prazo combinado) e o rodapé dizendo o que falta.
 */
export function TransitionDialog({
  detail,
  transition,
  pending,
  onCancel,
  onConfirm,
  suggestedInstructions = '',
}: TransitionDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const today = todayInSaoPaulo(useNow());
  const id = useId();
  const req = transition.requirements;
  const needsTeam = req.team || transition.toStepType === 'field';
  // Em campo, sem equipe só quando a atividade atual segue (ajuste ou reagendamento): fora
  // disso a ocorrência ficaria na etapa sem atividade.
  const continues = activityContinues(detail.activeWorkOrder, transition.toStepType);
  const teamRequired = req.team || (transition.toStepType === 'field' && !continues);
  const needsDueDate = req.dueDate || needsTeam;

  const [texts, setTexts] = useState<TransitionTexts>(EMPTY_TRANSITION_TEXTS);
  const [teamChoice, setTeamChoice] = useState<string | null>(null);
  // O padrão é o prazo configurado na etapa de destino; sem ele, o da categoria.
  const suggestedDue = addDays(
    today,
    Math.max(1, transition.toStepSlaDays ?? detail.category.defaultDeadlineDays),
  );
  const [dueDate, setDueDate] = useState(suggestedDue);
  const [instructions, setInstructions] = useState(suggestedInstructions);
  // Fotos da transição (#11): exigidas pela transição ou opcionais.
  const [photoItems, setPhotoItems] = useState<PhotoItem[]>([]);
  const photos = photoState(photoItems);

  const teamsQuery = useQuery({
    queryKey: ['occurrence-teams', tenantId, detail.id, transition.toDepartmentId],
    queryFn: () =>
      session.withAuth(() =>
        api.panelTeams(tenantId, detail.id, {
          departmentId: transition.toDepartmentId ?? undefined,
        }),
      ),
    enabled: needsTeam,
  });
  const teams = teamsQuery.data;
  // Quando a atividade atual segue, nada vem marcado: marcar uma equipe troca o ajuste (ou o
  // reagendamento) por uma atividade nova, e isso tem de ser escolha da pessoa.
  const teamId =
    teamChoice ?? (teams && !continues ? defaultTeamId(teams.items, teams.suggestedTeamId) : null);

  // O que falta, na ordem dos campos, e o campo que resolve; `null` quando dá para confirmar.
  let missing: string | null = null;
  let missingAt: 'team' | 'due' | 'reason' | 'citizen' | 'comment' | 'photo' | null = null;
  // Sem equipe para escolher (carregando, falhou, posto vazio): o rodapé diz por quê.
  const unavailable = needsTeam ? teamsUnavailable(teams, teamsQuery.error, 'seguir') : null;
  if (teamRequired && !teamId) {
    missing = unavailable ?? MISSING_TEAM;
    missingAt = unavailable ? null : 'team';
  } else if (needsDueDate && (req.dueDate || dueDate !== '') && !(dueDate >= today)) {
    missing = MISSING_DUE;
    missingAt = 'due';
  } else {
    const textMissing = transitionTextMissing(transition, texts);
    if (textMissing) {
      missing = textMissing.text;
      missingAt = textMissing.key;
    } else {
      missing = photoMissing(req.photo, photos);
      missingAt = missing ? 'photo' : null;
    }
  }
  const missingId = `${id}-missing`;
  const effectId = `${id}-effect`;
  const missingFor = (field: typeof missingAt) => ({
    id: missingId,
    text: missingAt === field ? missing : null,
  });
  const canSubmit = !pending && missing === null;

  function submit() {
    onConfirm({
      transition: transition.key,
      ...transitionTextBody(transition, texts),
      ...(needsTeam && teamId ? { teamId } : {}),
      ...(needsDueDate && dueDate ? { dueDate } : {}),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      ...(photos.keys.length > 0 ? { photoKeys: photos.keys } : {}),
    });
  }

  const subtitle = [detail.category.name, detail.address, reportsLabel(detail.requestCount)]
    .filter(Boolean)
    .join(' · ');
  const chosenTeam = teams?.items.find((team) => team.id === teamId);
  // O mesmo efeito dos Impedimentos: quem fica com a atividade e o que os cidadãos veem.
  const effect = transitionEffect({
    activeWorkOrder: detail.activeWorkOrder,
    to: {
      stepType: transition.toStepType,
      stepName: transition.toStepName,
      departmentName: transition.toDepartmentName,
      publicStatus: transition.toPublicStatus,
    },
    newTeam:
      needsTeam && chosenTeam
        ? { id: chosenTeam.id, name: chosenTeam.name, idle: !hasActiveAgent(chosenTeam) }
        : null,
    currentPublicStatus: publicStatusOf(detail.status),
    count: detail.requestCount,
    citizensRead: transitionCitizensRead(transition, texts),
  });

  // O botão diz a equipe escolhida ("Atribuir à Equipe Obras – Centro", A339) e, sem agente
  // ativo, que é de propósito ("Atribuir mesmo assim", como nos Impedimentos; A316). Os dois
  // juntos não cabiam no celular: o nome e o aviso já estão na opção marcada.
  const idleTeam = needsTeam && chosenTeam ? !hasActiveAgent(chosenTeam) : false;
  const assigning = /^Atribuir a uma equipe$/i.test(transition.label);
  const confirmLabel =
    needsTeam && chosenTeam && assigning
      ? idleTeam
        ? 'Atribuir mesmo assim'
        : `Atribuir ${withTeam(chosenTeam.name, 'a')}`
      : `${transition.label}${idleTeam ? ' mesmo assim' : ''}`;

  return (
    <Dialog
      title={transition.label}
      subtitle={subtitle}
      onClose={onCancel}
      dirty={
        photoItems.length > 0 ||
        Object.values(texts).some((text) => text.trim() !== '') ||
        instructions.trim() !== suggestedInstructions.trim()
      }
      footer={
        <>
          {/* O efeito desde a abertura, anunciado a cada troca; o que falta fica sob o campo. */}
          <p id={effectId} className={effectStyles.effect} aria-live="polite">
            {teamRequired && unavailable ? unavailable : effect}
          </p>
          <DialogCancelButton disabled={pending} />
          <Button
            size="sm"
            disabled={!canSubmit}
            aria-describedby={
              missingAt ? missingId : missing ? `${effectId} ${id}-reason` : undefined
            }
            onClick={submit}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {needsTeam ? (
        <TeamOptions
          data={teams}
          error={teamsQuery.error}
          reasonId={`${id}-reason`}
          onRetry={() => void teamsQuery.refetch()}
          teamId={teamId}
          onChange={setTeamChoice}
          singleOccurrence
          optional={!teamRequired}
          missing={missingFor('team')}
        />
      ) : null}

      {needsDueDate ? (
        <DueDateField
          // Com atividade, a transição substitui o prazo que já existe.
          label={detail.activeWorkOrder ? 'Novo prazo combinado' : 'Prazo combinado'}
          hint={req.dueDate ? 'obrigatório' : 'visível só para a prefeitura e a equipe'}
          help={suggestedDueHelp(dueDate === suggestedDue)}
          value={dueDate}
          onChange={setDueDate}
          missing={missingFor('due')}
        />
      ) : null}

      {needsTeam ? (
        <CopyInstructionsButton
          current={detail.activeWorkOrder?.managerInstructions}
          value={instructions}
          onCopy={setInstructions}
          fieldId={`${id}-instructions`}
        />
      ) : null}
      {needsTeam ? (
        <TextField
          id={`${id}-instructions`}
          label="Instruções para o agente"
          hint="opcional"
          help={
            suggestedInstructions
              ? 'Já vem com a contestação do cidadão, para o agente saber o que não resolveu. Aparece no topo da atividade; o cidadão não vê.'
              : 'Aparece no topo da atividade do agente. O cidadão não vê.'
          }
          rows={2}
          max={TRANSITION_COMMENT_MAX}
          value={instructions}
          onChange={setInstructions}
        />
      ) : null}

      <TransitionTextFields
        transition={transition}
        idPrefix={id}
        texts={texts}
        onChange={setTexts}
        missing={{
          id: missingId,
          key:
            missingAt === 'team' || missingAt === 'due' || missingAt === 'photo' ? null : missingAt,
          text: missing,
        }}
      />

      <PhotoPicker
        items={photoItems}
        onItemsChange={setPhotoItems}
        required={req.photo}
        missing={missingFor('photo')}
      />
    </Dialog>
  );
}
