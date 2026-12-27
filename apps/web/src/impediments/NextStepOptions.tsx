import {
  MANAGER_INSTRUCTIONS_MAX,
  REJECT_REASON_MAX,
  REJECT_REASON_MIN,
  type AvailableWorkflowTransition,
  type ImpedimentDetail,
  type RequestStatus,
  type WorkflowStepType,
  type WorkflowTransitionBody,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Building2, CalendarClock, CircleX, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { suggestedDueHelp, todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import { DueDateField } from '../occurrence/DueDateField';
import { CopyInstructionsButton } from '../occurrence/CopyInstructionsButton';
import { defaultTeamId, hasActiveAgent } from '../occurrence/team-meta';
import { NoTeams, TeamOptions, TeamsLoadError } from '../occurrence/TeamOptions';
import { occurrenceWorkflowKey } from '../occurrence/use-occurrence-actions';
import { rejectHelp } from '../occurrence/reject-help';
import { MISSING_DUE, MISSING_TEAM, teamsUnavailable } from '../occurrence/effect-text';
import { PhotoPicker } from '../occurrence/PhotoPicker';
import { photoMissing, photoState, type PhotoItem } from '../occurrence/photo-upload';
import { TransitionTextFields } from '../occurrence/TransitionTextFields';
import {
  EMPTY_TRANSITION_TEXTS,
  transitionCitizensRead,
  transitionTextBody,
  transitionTextMissing,
  type TransitionTexts,
} from '../occurrence/transition-text';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import fields from '../ui/Field.module.css';
import styles from './NextStepOptions.module.css';
import { MissingNote } from '../ui/MissingNote';
import { isNextStep } from './next-step-missing';

/** Próximo passo completo, pronto para enviar. */
export type NextStep =
  | {
      kind: 'reassign';
      teamId: string;
      teamName: string;
      /** A equipe não tem agente ativo: o botão avisa que é "mesmo assim". */
      idle: boolean;
      dueDate: string;
      instructions: string | null;
    }
  | { kind: 'reschedule'; dueDate: string }
  | { kind: 'reject'; reason: string }
  | {
      kind: 'transition';
      transition: string;
      label: string;
      /** Para onde vai e o que os cidadãos passam a ver: o rodapé diz o efeito. */
      toStepName: string;
      toPublicStatus: RequestStatus | null;
      /** Os textos, como o diálogo da gaveta manda (comentário, mensagem pública, motivo). */
      body: Pick<WorkflowTransitionBody, 'comment' | 'publicNote' | 'reason' | 'photoKeys'>;
    };

/**
 * A opção marcada, mesmo incompleta: o bastante para o rodapé dizer o efeito antes de a pessoa
 * preencher (quem fica com a atividade e o que os cidadãos veem).
 */
export type NextStepPreview =
  | {
      kind: 'reassign';
      teamName: string | null;
      idle: boolean;
      /** Por que ainda não dá para escolher equipe (carregando, falhou, posto sem outra). */
      unavailable: string | null;
    }
  | { kind: 'reschedule' }
  | { kind: 'reject' }
  | {
      kind: 'transition';
      label: string;
      toStepType: WorkflowStepType;
      toStepName: string;
      toDepartmentName: string | null;
      toPublicStatus: RequestStatus | null;
      /** O texto escrito chega a quem relatou. */
      citizensRead: boolean;
    };

/** Opção marcada: uma das três com formulário próprio ou `t:<chave>` de outra transição do fluxo. */
type Kind = 'reassign' | 'reschedule' | 'reject' | `t:${string}`;

/** Transições do fluxo que têm cartão próprio (com formulário rico). */
const KNOWN: Record<string, 'reassign' | 'reschedule' | 'reject'> = {
  reatribuir: 'reassign',
  reagendar: 'reschedule',
  recusar: 'reject',
};
const FIXED: ('reassign' | 'reschedule' | 'reject')[] = ['reassign', 'reschedule', 'reject'];

/**
 * Outra transição cabe num cartão genérico quando só pede comentário, motivo e/ou foto (a foto
 * entrou no #11: antes, a transição que exigia foto sumia daqui sem aviso).
 */

function isSimple(t: AvailableWorkflowTransition): boolean {
  const r = t.requirements;
  return !r.team && !r.dueDate && t.toStepType !== 'field';
}

export interface NextStepOptionsProps {
  impediment: ImpedimentDetail;
  /**
   * Recebe o passo quando a opção marcada está completa (`null` enquanto não está), o que falta
   * para completá-la e a opção marcada (`null` sem nenhuma), para o rodapé dizer o efeito já.
   */
  onChange: (
    step: NextStep | null,
    missing: string | null,
    preview: NextStepPreview | null,
  ) => void;
  /** Id do aviso do que falta, dentro do cartão marcado: o botão do rodapé aponta para ele. */
  missingId: string;
}

const teamsKey = (tenantId: string, occurrenceId: string) =>
  ['occurrence', occurrenceId, 'teams', tenantId] as const;

function Option(props: {
  kind: Kind;
  selected: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  subtitle: string;
  danger?: boolean;
  /** Opção recomendada pelo motivo do impedimento: marca "Sugerido" ao lado do título. */
  suggested?: boolean;
  /** O que falta na opção marcada, sob os campos dela (junto de onde se resolve). */
  missing?: { id: string; text: string | null };
  children?: ReactNode;
}) {
  const { selected, onSelect, icon, title, subtitle, danger, suggested, missing, children } = props;
  const fieldsRef = useRef<HTMLDivElement>(null);
  // Ao marcar, os campos abrem abaixo do cartão: rola até eles (no tablet e no celular ficavam
  // atrás do rodapé). `?.` porque o jsdom não tem `scrollIntoView`.
  useEffect(() => {
    if (selected) fieldsRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  return (
    <div className={`${styles.option} ${selected ? styles.optionSelected : ''}`}>
      <label className={styles.optionHead}>
        <input
          type="radio"
          name="next-step"
          className={styles.radio}
          checked={selected}
          onChange={onSelect}
        />
        <span className={danger ? styles.dangerIcon : styles.icon}>{icon}</span>
        <span className={styles.optionText}>
          <span className={danger ? styles.dangerTitle : styles.optionTitle}>
            {title}
            {suggested ? (
              <>
                <span className={styles.srOnly}>, </span>
                <span className={styles.suggested}>Sugerido</span>
              </>
            ) : null}
          </span>
          <span className={styles.optionSubtitle}>{subtitle}</span>
        </span>
      </label>
      {selected ? (
        <div ref={fieldsRef} className={styles.fields}>
          {children}
          {missing?.text ? (
            <MissingNote id={missing.id} text={missing.text} quiet={isNextStep(missing.text)} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Opções da W4, vindas do fluxo da ocorrência: reatribuir, reagendar e recusar têm cartão
 * próprio; outras transições do impedimento (ex.: "Devolver para triagem") entram num cartão
 * genérico com os campos que exigem. Sem fluxo, as três de sempre. Nenhuma vem marcada.
 */
export function NextStepOptions({ impediment, onChange, missingId }: NextStepOptionsProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const instructionsId = useId();
  const rescheduleId = useId();
  const reasonId = useId();
  const reasonHelpId = useId();
  const [kind, setKind] = useState<Kind | null>(null);
  // Mais de 3 caminhos: os 2 primeiros (o sugerido, Reatribuir) à vista, o resto sob demanda.
  const [showAll, setShowAll] = useState(false);
  const [teamChoice, setTeamChoice] = useState<string | null>(null);
  const [dueChoice, setDueChoice] = useState<string | null>(null);
  // Começa vazio, como no Reatribuir da gaveta: "Usar as instruções atuais" copia de propósito.
  const [instructions, setInstructions] = useState('');
  const [reason, setReason] = useState('');
  const [genericText, setGenericText] = useState<TransitionTexts>(EMPTY_TRANSITION_TEXTS);
  const genericId = useId();
  // Fotos da transição genérica (#11), como no diálogo da gaveta.
  const [photoItems, setPhotoItems] = useState<PhotoItem[]>([]);
  const photos = photoState(photoItems);

  const workflowQuery = useQuery({
    queryKey: occurrenceWorkflowKey(impediment.occurrenceId),
    queryFn: () =>
      session.withAuth(() => api.panelOccurrenceWorkflow(tenantId, impediment.occurrenceId)),
  });
  const transitions = workflowQuery.data?.availableTransitions ?? null;
  // Ordem e lista do fluxo; sem fluxo (ou sem carregar), as três de sempre.
  const flowKeys: Kind[] = transitions
    ? transitions.flatMap((t): Kind[] =>
        KNOWN[t.key] ? [KNOWN[t.key]!] : isSimple(t) ? [`t:${t.key}`] : [],
      )
    : FIXED;
  // Vazamento de água ou esgoto: a ida para a pendência da concessionária vem primeiro (RF-10).
  const suggestedKey: Kind | null =
    impediment.reason === 'utility_leak'
      ? (flowKeys.find(
          (key) =>
            key.startsWith('t:') &&
            transitions?.find((t) => `t:${t.key}` === key)?.toPublicStatus === 'pending_utility',
        ) ?? null)
      : null;
  // Recusar é a saída de exceção: vai por último, como na gaveta (depois de Reatribuir e Mudar prazo).
  const ordered = [
    ...flowKeys.filter((key) => key !== 'reject'),
    ...flowKeys.filter((key) => key === 'reject'),
  ];
  const optionKeys = suggestedKey
    ? [suggestedKey, ...ordered.filter((key) => key !== suggestedKey)]
    : ordered;
  const collapsed = !showAll && optionKeys.length > 3;
  // O escolhido nunca fica escondido.
  const visibleKeys = collapsed
    ? optionKeys.filter((key, index) => index < 2 || key === kind)
    : optionKeys;
  const hiddenCount = optionKeys.length - visibleKeys.length;
  const generic = (key: Kind) =>
    key.startsWith('t:') ? transitions?.find((t) => `t:${t.key}` === key) : undefined;

  const needsTeams = kind === 'reassign' || kind === 'reschedule';
  const teams = useQuery({
    queryKey: teamsKey(tenantId, impediment.occurrenceId),
    queryFn: () => session.withAuth(() => api.panelTeams(tenantId, impediment.occurrenceId)),
    enabled: needsTeams,
    staleTime: 0,
    gcTime: 0,
  });
  const data = teams.data;
  const others = data?.items.filter((team) => team.id !== impediment.teamId) ?? [];
  // A sugerida só vale se for outra equipe; nada vem marcado numa equipe sem agente.
  const suggested =
    data?.suggestedTeamId && data.suggestedTeamId !== impediment.teamId
      ? data.suggestedTeamId
      : null;
  const selectedTeam =
    others.find((team) => team.id === teamChoice) ??
    others.find((team) => team.id === defaultTeamId(others, suggested));
  const dueDate = dueChoice ?? data?.defaultDueDate ?? '';
  // Mesma ajuda de Mudar prazo: enquanto a data é a sugerida, diz de onde ela veio.
  const suggestedHelp = suggestedDueHelp(dueChoice === null && Boolean(data?.defaultDueDate));
  const dueHelp = [suggestedHelp, 'Visível só para a prefeitura e a equipe.']
    .filter(Boolean)
    .join(' ');
  const trimmedReason = reason.trim();

  let step: NextStep | null = null;
  if (kind === 'reassign' && selectedTeam && dueDate >= today && dueDate !== '') {
    step = {
      kind,
      teamId: selectedTeam.id,
      teamName: selectedTeam.name,
      idle: !hasActiveAgent(selectedTeam),
      dueDate,
      instructions: instructions.trim() === '' ? null : instructions.trim(),
    };
  } else if (kind === 'reschedule' && dueDate >= today && dueDate !== '') {
    step = { kind, dueDate };
  } else if (
    kind === 'reject' &&
    trimmedReason.length >= REJECT_REASON_MIN &&
    trimmedReason.length <= REJECT_REASON_MAX
  ) {
    step = { kind, reason: trimmedReason };
  } else if (kind?.startsWith('t:')) {
    const t = generic(kind);
    // As mesmas regras do diálogo da gaveta (mínimo do motivo, mensagem na etapa do cidadão,
    // fotos enviadas e, quando a transição exige, ao menos uma).
    if (
      t &&
      !transitionTextMissing(t, genericText) &&
      !photoMissing(t.requirements.photo, photos)
    ) {
      step = {
        kind: 'transition',
        transition: t.key,
        label: t.label,
        toStepName: t.toStepName,
        toPublicStatus: t.toPublicStatus,
        body: {
          ...transitionTextBody(t, genericText),
          ...(photos.keys.length > 0 ? { photoKeys: photos.keys } : {}),
        },
      };
    }
  }

  // Carregando, falhou ou o posto não tem outra equipe: o mesmo texto do Reatribuir da gaveta,
  // no rodapé (no lugar do efeito); o cartão mostra a saída (tentar de novo, cadastrar).
  const unavailable =
    kind === 'reassign'
      ? teamsUnavailable(data ? { ...data, items: others } : undefined, teams.error, 'reatribuir')
      : null;

  // O que falta na opção marcada, na ordem em que a pessoa preenche.
  let missing: string | null = null;
  if (!step) {
    if (!kind) missing = 'Escolha o próximo passo.';
    else if (kind === 'reassign') {
      if (unavailable) missing = unavailable;
      else if (!selectedTeam) missing = MISSING_TEAM;
      else missing = MISSING_DUE;
    } else if (kind === 'reschedule') missing = MISSING_DUE;
    else if (kind === 'reject') {
      missing =
        trimmedReason === ''
          ? 'Escreva o motivo para quem relatou.'
          : `Escreva pelo menos ${REJECT_REASON_MIN} caracteres no motivo.`;
    } else {
      const t = generic(kind);
      missing = t
        ? (transitionTextMissing(t, genericText)?.text ??
          photoMissing(t.requirements.photo, photos))
        : null;
    }
  }

  let preview: NextStepPreview | null = null;
  if (kind === 'reassign') {
    preview = {
      kind,
      teamName: selectedTeam?.name ?? null,
      idle: selectedTeam ? !hasActiveAgent(selectedTeam) : false,
      unavailable,
    };
  } else if (kind === 'reschedule' || kind === 'reject') {
    preview = { kind };
  } else if (kind) {
    const t = generic(kind);
    if (t) {
      preview = {
        kind: 'transition',
        label: t.label,
        toStepType: t.toStepType,
        toStepName: t.toStepName,
        toDepartmentName: t.toDepartmentName,
        toPublicStatus: t.toPublicStatus,
        citizensRead: transitionCitizensRead(t, genericText),
      };
    }
  }

  const stepKey = step ? JSON.stringify(step) : null;
  const previewKey = preview ? JSON.stringify(preview) : null;
  useEffect(() => {
    onChange(step, missing, preview);
    // `stepKey` e `previewKey` resumem o conteúdo de `step` e `preview`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepKey, missing, previewKey]);
  // Sem opção marcada, o rodapé diz o que falta; com uma marcada, o aviso vai sob os campos dela.
  const missingNote = { id: missingId, text: kind ? missing : null };

  const cards: Record<'reassign' | 'reschedule' | 'reject', ReactNode> = {
    reassign: (
      <Option
        key="reassign"
        kind="reassign"
        selected={kind === 'reassign'}
        onSelect={() => setKind('reassign')}
        icon={<Users size={18} aria-hidden="true" />}
        title="Reatribuir a outra equipe"
        subtitle="Outra equipe assume a atividade, com suas instruções"
      >
        {teams.isError && !data ? (
          <TeamsLoadError
            id={`${missingId}-reason`}
            error={teams.error}
            onRetry={() => void teams.refetch()}
          />
        ) : null}
        {data && others.length === 0 ? (
          <NoTeams id={`${missingId}-reason`} departmentName={data.departmentName} other />
        ) : null}
        {others.length > 0 ? (
          <>
            {/* Os mesmos cartões do Atribuir: agentes, atividades, distância e o selo. */}
            <TeamOptions
              data={data ? { ...data, items: others, suggestedTeamId: suggested } : undefined}
              error={null}
              teamId={selectedTeam?.id ?? null}
              onChange={setTeamChoice}
              singleOccurrence
              // O que falta fica sob o campo que resolve, como no Atribuir.
              missing={{ id: missingId, text: missing === MISSING_TEAM ? missing : null }}
            />
            <DueDateField
              // Reatribuir substitui o prazo que já existe.
              label="Novo prazo combinado"
              // A nota vai para a ajuda: na linha do rótulo, os dois quebravam (A275).
              help={dueHelp}
              value={dueDate}
              onChange={setDueChoice}
              missing={{ id: missingId, text: missing === MISSING_DUE ? missing : null }}
            />
            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor={instructionsId} className={styles.label}>
                  Instruções para o agente
                </label>
                <span className={styles.hint}>opcional</span>
              </div>
              <CopyInstructionsButton
                current={impediment.managerInstructions}
                value={instructions}
                onCopy={setInstructions}
                fieldId={instructionsId}
              />
              <textarea
                id={instructionsId}
                className={fields.textarea}
                rows={3}
                maxLength={MANAGER_INSTRUCTIONS_MAX}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </div>
          </>
        ) : null}
      </Option>
    ),
    reschedule: (
      <Option
        key="reschedule"
        kind="reschedule"
        selected={kind === 'reschedule'}
        onSelect={() => setKind('reschedule')}
        missing={missingNote}
        icon={<CalendarClock size={18} aria-hidden="true" />}
        title="Reagendar com a mesma equipe"
        subtitle="Define um novo prazo combinado; a equipe atual continua responsável"
      >
        <DueDateField
          key={rescheduleId}
          label="Novo prazo combinado"
          help={dueHelp}
          value={dueDate}
          onChange={setDueChoice}
        />
      </Option>
    ),
    reject: (
      <Option
        key="reject"
        kind="reject"
        danger
        selected={kind === 'reject'}
        onSelect={() => setKind('reject')}
        missing={missingNote}
        icon={<CircleX size={18} aria-hidden="true" />}
        title="Recusar"
        subtitle="Você escreve o motivo que chega a quem relatou"
      >
        <div className={styles.field}>
          <div className={styles.labelRow}>
            <label htmlFor={reasonId} className={styles.label}>
              Motivo para quem relatou
            </label>
            <span className={styles.hint}>obrigatório</span>
          </div>
          <textarea
            id={reasonId}
            className={fields.textarea}
            rows={3}
            maxLength={REJECT_REASON_MAX}
            value={reason}
            // O que falta também é lido no campo: o botão desativado não recebe foco.
            aria-describedby={missingNote.text ? `${reasonHelpId} ${missingId}` : reasonHelpId}
            onChange={(event) => setReason(event.target.value)}
          />
          <p id={reasonHelpId} className={styles.hint}>
            {rejectHelp(impediment.activeRequestCount)}
          </p>
        </div>
      </Option>
    ),
  };

  function genericCard(key: Kind) {
    const t = generic(key);
    if (!t) return null;
    return (
      <Option
        key={key}
        kind={key}
        selected={kind === key}
        onSelect={() => setKind(key)}
        suggested={key === suggestedKey}
        // A pendência da concessionária tem o seu ícone; as demais idas, o de mudar de etapa.
        icon={
          t.toPublicStatus === 'pending_utility' ? (
            <Building2 size={18} aria-hidden="true" />
          ) : (
            <ArrowRightLeft size={18} aria-hidden="true" />
          )
        }
        title={t.label}
        subtitle={`Leva para ${t.toStepName}${t.toDepartmentName ? ` · ${t.toDepartmentName}` : ''}`}
      >
        {/* Os mesmos campos do diálogo da gaveta; o que falta fica sob o campo que resolve. */}
        <TransitionTextFields
          transition={t}
          idPrefix={genericId}
          texts={genericText}
          onChange={setGenericText}
          missing={{
            id: missingId,
            key: kind === key ? (transitionTextMissing(t, genericText)?.key ?? null) : null,
            text: kind === key ? missing : null,
          }}
        />
        <PhotoPicker
          items={photoItems}
          onItemsChange={setPhotoItems}
          required={t.requirements.photo}
          missing={{
            id: missingId,
            text:
              kind === key && !transitionTextMissing(t, genericText)
                ? photoMissing(t.requirements.photo, photos)
                : null,
          }}
        />
      </Option>
    );
  }

  return (
    <div className={styles.options}>
      {workflowQuery.isPending ? (
        <p className={styles.message}>Carregando as opções do fluxo…</p>
      ) : (
        <>
          {visibleKeys.map((key) =>
            key.startsWith('t:') ? genericCard(key) : cards[key as keyof typeof cards],
          )}
          {hiddenCount > 0 ? (
            <button type="button" className={styles.moreOptions} onClick={() => setShowAll(true)}>
              {hiddenCount === 1
                ? 'Mostrar outro caminho'
                : `Mostrar outros ${hiddenCount} caminhos`}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
