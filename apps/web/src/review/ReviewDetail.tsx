import { ApiError } from '@alocidadao/api-client';
import {
  PUBLIC_NOTE_MAX,
  PUBLIC_NOTE_MIN,
  type ReviewDetail,
  type ReworkBody,
  type ReworkReason,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { CircleX, ClipboardCopy, ImageOff, TriangleAlert, Undo2, Send, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useWorkOrderDecision } from '../work/use-work-order-decision';
import { CitizenReports } from '../work/CitizenReports';
import { WorkOrderHeader } from '../work/WorkOrderHeader';
import { RejectDialog } from '../occurrence/RejectDialog';
import { PhotoToggle } from './PhotoToggle';
import { ReworkDialog } from './ReworkDialog';
import { clearReviewDraft, loadReviewDraft, saveReviewDraft } from './review-draft';
import { reviewQueueKey } from './review-keys';
import { focusAndFlash } from '../ui/focus-and-flash';
import { LoadError } from '../ui/LoadError';
import styles from './ReviewDetail.module.css';
import { withTeam } from '../format/team';
import { MissingLink } from '../ui/MissingNote';
import { RowMenu } from '../ui/RowMenu';

const reviewKey = (tenantId: string, id: string) => ['review', tenantId, id] as const;

/** Quem recebe e o quê: sem foto marcada, diz que vai só o texto (como a confirmação). */
function citizensHelp(count: number, photos: number): string {
  const who = count > 1 ? `Os ${count} cidadãos recebem` : 'O cidadão recebe';
  if (photos === 0) return `${who} só este texto: nenhuma foto marcada.`;
  return `${who} este texto e ${photos === 1 ? 'a foto marcada' : `as ${photos} fotos marcadas`}.`;
}

/** Por que "Publicar" está desativado: o que falta no texto. */
function missingNote(length: number): string {
  if (length === 0) return 'Escreva o texto antes de publicar.';
  const left = PUBLIC_NOTE_MIN - length;
  return left === 1 ? 'Falta 1 caractere no texto.' : `Faltam ${left} caracteres no texto.`;
}

/** Detalhe da W3: fotos do serviço, relato do agente, texto para o cidadão e as duas decisões. */
export function ReviewDetailView({ workOrderId }: { workOrderId: string }) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const query = useQuery({
    queryKey: reviewKey(tenantId, workOrderId),
    queryFn: () => session.withAuth(() => api.panelReview(tenantId, workOrderId)),
    // Sai do cache ao fechar: um item que volta à fila não abre com o texto e as fotos antigos.
    gcTime: 0,
  });
  if (query.error) {
    return (
      <div className={styles.state}>
        <LoadError
          message={
            query.error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE
          }
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  if (!query.data) return null;
  return <ReviewForm review={query.data} />;
}

function ReviewForm({ review }: { review: ReviewDetail }) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const noteId = useId();
  const missingId = useId();
  const noteRef = useRef<HTMLTextAreaElement>(null);
  // Trocar de item na fila não perde o que a pessoa já escreveu e marcou: volta o rascunho.
  const [draft] = useState(() => loadReviewDraft(tenantId, review.workOrderId));
  const [checked, setChecked] = useState<string[]>(() => {
    const ids = review.pendingPhotos.map((p) => p.id);
    return draft ? draft.checked.filter((id) => ids.includes(id)) : ids;
  });
  // Começa vazio: o relato do agente é interno. "Usar o relato do agente" copia de propósito.
  const [note, setNote] = useState(draft?.note ?? '');
  const [touched, setTouched] = useState(draft !== null);
  useEffect(() => {
    if (touched) saveReviewDraft(tenantId, review.workOrderId, { note, checked });
  }, [touched, note, checked, tenantId, review.workOrderId]);
  const agentNote = review.agentNote?.trim() ?? '';
  // Aberto com os motivos já marcados (o aviso de "sem foto" abre com "Tirar novas fotos").
  const [reworking, setReworking] = useState<ReworkReason[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Recusar depois do serviço (ex.: o problema não era da prefeitura): o mesmo diálogo da gaveta.
  const [rejecting, setRejecting] = useState(false);
  const trimmed = note.trim();
  const validNote = trimmed.length >= PUBLIC_NOTE_MIN && trimmed.length <= PUBLIC_NOTE_MAX;
  const count = review.activeRequestCount;
  const selectedPhotos = review.pendingPhotos.filter((photo) => checked.includes(photo.id));

  const { pending, decide } = useWorkOrderDecision({
    tenantId,
    queueKey: reviewQueueKey(tenantId),
  });

  function publish() {
    void decide(
      () =>
        session.withAuth(() =>
          api.panelPublish(tenantId, review.workOrderId, {
            publicNote: trimmed,
            publishedPhotoIds: review.pendingPhotos
              .map((photo) => photo.id)
              .filter((id) => checked.includes(id)),
          }),
        ),
      'Publicado para os cidadãos.',
      'Nada foi publicado.',
    ).then((done) => {
      if (!done) return;
      clearReviewDraft(tenantId, review.workOrderId);
      setConfirming(false);
    });
  }

  function rework(body: ReworkBody) {
    void decide(
      () => session.withAuth(() => api.panelRework(tenantId, review.workOrderId, body)),
      'Devolvida ao agente.',
      'A atividade não foi devolvida.',
    ).then((done) => {
      if (!done) return;
      clearReviewDraft(tenantId, review.workOrderId);
      setReworking(null);
    });
  }

  function reject(reason: string) {
    void decide(
      () => session.withAuth(() => api.panelReject(tenantId, review.occurrenceId, { reason })),
      'Ocorrência recusada.',
      'A ocorrência não foi recusada.',
    ).then((done) => {
      if (!done) return;
      clearReviewDraft(tenantId, review.workOrderId);
      setRejecting(false);
    });
  }

  return (
    <>
      <WorkOrderHeader
        header={review}
        dateLabel="Concluído em"
        lastItem={
          <>
            <Users size={16} aria-hidden="true" />
            {count === 1 ? '1 cidadão aguardando' : `${count} cidadãos aguardando`}
          </>
        }
      />
      <div className={styles.body}>
        {/* Primeiro no código: empilhado (tablet, celular), o único campo obrigatório fica perto
            do topo, e a ordem do teclado acompanha. Lado a lado, o CSS a põe à direita. */}
        <div className={`${styles.column} ${styles.writeColumn}`}>
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>Relato do agente</h3>
            <span className={styles.hint}>interno · não é enviado</span>
          </div>
          <p className={styles.agentNote}>{review.agentNote || 'O agente não escreveu relato.'}</p>
          {/* Sem foto, o cidadão não vê o "depois". O aviso vem logo acima do texto: na coluna das
              fotos, empilhado a 1280, ficava abaixo do campo e se publicava sem vê-lo. */}
          {review.pendingPhotos.length === 0 ? (
            <div className={styles.noPhotos} role="status">
              <p>
                <ImageOff size={18} aria-hidden="true" />
                Sem foto do serviço: quem relatou não vai ver o resultado.
              </p>
              {/* Link, não botão: é o mesmo "Devolver ao agente" do rodapé, com o motivo já marcado.
                  Um segundo botão de contorno brigava com o rodapé (A306). */}
              <button
                type="button"
                className={styles.noPhotosLink}
                disabled={pending}
                onClick={() => setReworking(['new_photos'])}
              >
                Pedir novas fotos ao agente
              </button>
            </div>
          ) : null}
          <div className={styles.titleRow}>
            <label htmlFor={noteId} className={styles.sectionTitle}>
              Texto para quem relatou
            </label>
            <span className={styles.hint}>
              {/* Só enquanto há texto: esvaziado, não há rascunho para retomar. */}
              {draft?.note && trimmed ? 'obrigatório · rascunho retomado' : 'obrigatório'}
            </span>
          </div>
          <textarea
            ref={noteRef}
            id={noteId}
            className={styles.textarea}
            rows={5}
            maxLength={PUBLIC_NOTE_MAX}
            // O que falta para publicar também é lido no campo: o botão desativado não recebe foco.
            aria-describedby={validNote ? undefined : missingId}
            value={note}
            onChange={(event) => {
              setTouched(true);
              setNote(event.target.value);
            }}
          />
          <div className={styles.noteActions}>
            <p className={styles.help}>
              <Users size={16} aria-hidden="true" />
              {citizensHelp(count, selectedPhotos.length)}
            </p>
            {agentNote ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<ClipboardCopy size={16} aria-hidden="true" />}
                onClick={() => {
                  setTouched(true);
                  setNote(agentNote);
                }}
              >
                Usar o relato do agente
              </Button>
            ) : null}
          </div>
        </div>
        <div className={styles.column}>
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>Fotos do serviço</h3>
            {review.pendingPhotos.length > 0 ? (
              <span className={styles.hint}>marque as que o cidadão vai ver</span>
            ) : null}
          </div>
          {review.pendingPhotos.length > 0 ? (
            <div className={styles.photos}>
              {review.pendingPhotos.map((photo) => (
                <PhotoToggle
                  key={photo.id}
                  variant="publish"
                  url={photo.url}
                  checked={checked.includes(photo.id)}
                  onChange={(on) => {
                    setTouched(true);
                    setChecked((current) =>
                      on ? [...current, photo.id] : current.filter((id) => id !== photo.id),
                    );
                  }}
                />
              ))}
            </div>
          ) : (
            // O aviso (com devolver pedindo fotos) fica acima do texto, onde se decide publicar.
            <p className={styles.noPhotosNote}>O agente não enviou foto.</p>
          )}
          {/* O aviso de privacidade só aparece quando há foto para conferir. */}
          {review.pendingPhotos.length > 0 ? (
            <p className={styles.warning}>
              <TriangleAlert size={18} aria-hidden="true" />
              Antes de publicar, confira se nenhuma foto mostra rostos ou placas de carro.
            </p>
          ) : null}
          {/* O "antes": o que os cidadãos relataram, para comparar com o serviço. */}
          <CitizenReports reports={review.citizenReports} hint="para comparar" />
        </div>
      </div>
      <footer className={styles.footer}>
        {/* Botão desativado diz o que falta. */}
        {validNote ? null : (
          <p id={missingId} className={styles.footerHint}>
            {/* Leva até o campo: empilhado (celular, tablet), ele fica abaixo da dobra. */}
            <MissingLink
              text={missingNote(trimmed.length)}
              quiet={trimmed.length === 0}
              onClick={() => {
                if (noteRef.current) focusAndFlash(noteRef.current);
              }}
            />
          </p>
        )}
        {/* Exceção, longe do que resolve: à esquerda e sem caixa, como na gaveta. Antes das ações
            no código, para o Tab seguir a tela (empilhado, ele fica na linha acima delas). */}
        <Button
          variant="danger-text"
          icon={<CircleX size={16} aria-hidden="true" />}
          className={styles.refuse}
          disabled={pending}
          onClick={() => setRejecting(true)}
        >
          Recusar
        </Button>
        <Button
          variant="secondary"
          icon={<Undo2 size={18} aria-hidden="true" />}
          className={styles.rework}
          disabled={pending}
          onClick={() => setReworking([])}
        >
          Devolver ao agente
        </Button>
        <Button
          icon={<Send size={18} aria-hidden="true" />}
          className={styles.publish}
          disabled={!validNote || pending}
          aria-describedby={validNote ? undefined : missingId}
          onClick={() => setConfirming(true)}
        >
          Publicar para os cidadãos
        </Button>
        {/* Celular baixo: só a ação principal fica à vista; Devolver e Recusar vão para cá. */}
        <div className={styles.moreActions}>
          <RowMenu
            label="revisão"
            buttonLabel="Mais ações"
            // Escrito: só "⋯" escondia Devolver e Recusar de quem não sabe que estão ali (A309).
            showLabel
            placement="up"
            items={[
              { label: 'Devolver ao agente', onSelect: () => setReworking([]) },
              { label: 'Recusar', tone: 'danger', onSelect: () => setRejecting(true) },
            ]}
          />
        </div>
      </footer>
      {rejecting ? (
        <RejectDialog
          detail={{
            category: { name: review.categoryName },
            address: review.address,
            requestCount: review.activeRequestCount,
          }}
          teamName={review.teamName}
          effect={`O serviço registrado ${withTeam(review.teamName, 'por')} não é publicado; a ocorrência sai das filas e ${
            count === 1 ? 'o cidadão vê' : 'os cidadãos veem'
          } "Recusada".${trimmed ? ' O texto que você escreveu para publicar é descartado.' : ''}`}
          pending={pending}
          onCancel={() => setRejecting(false)}
          onConfirm={reject}
        />
      ) : null}
      {confirming ? (
        <ConfirmDialog
          title="Publicar para os cidadãos?"
          text={`${
            count === 1
              ? 'O cidadão que relatou recebe'
              : `Os ${count} cidadãos que relataram recebem`
          } este texto${selectedPhotos.length > 0 ? ' e as fotos abaixo' : ', sem fotos'}. Confira antes de publicar.`}
          confirmLabel="Publicar agora"
          tone="primary"
          pending={pending}
          onConfirm={publish}
          onClose={() => setConfirming(false)}
        >
          <blockquote className={styles.preview}>{trimmed}</blockquote>
          {selectedPhotos.length > 0 ? (
            <ul className={styles.previewPhotos} aria-label="Fotos que serão publicadas">
              {selectedPhotos.map((photo) => (
                <li key={photo.id}>
                  <img src={photo.url} alt="" />
                </li>
              ))}
            </ul>
          ) : null}
        </ConfirmDialog>
      ) : null}
      {reworking ? (
        <ReworkDialog
          review={review}
          initialReasons={reworking}
          pending={pending}
          onCancel={() => setReworking(null)}
          onConfirm={rework}
        />
      ) : null}
    </>
  );
}
