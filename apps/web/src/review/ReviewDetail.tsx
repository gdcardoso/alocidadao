import { ApiError } from '@alocidadao/api-client';
import {
  PUBLIC_NOTE_MAX,
  PUBLIC_NOTE_MIN,
  type ReviewDetail,
  type ReworkBody,
  type ReworkReason,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCopy, ImageOff, TriangleAlert, Undo2, Send, Users } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatDayMonth } from '../format/date';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useWorkOrderDecision } from '../work/use-work-order-decision';
import { WorkOrderHeader } from '../work/WorkOrderHeader';
import { PhotoToggle } from './PhotoToggle';
import { ReworkDialog } from './ReworkDialog';
import { clearReviewDraft, loadReviewDraft, saveReviewDraft } from './review-draft';
import { reviewQueueKey } from './review-keys';
import styles from './ReviewDetail.module.css';

const reviewKey = (tenantId: string, id: string) => ['review', tenantId, id] as const;

function citizensHelp(count: number): string {
  return count > 1
    ? `Os ${count} cidadãos recebem este texto e as fotos marcadas.`
    : 'O cidadão recebe este texto e as fotos marcadas.';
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
      <p className={styles.state}>
        {query.error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE}
      </p>
    );
  }
  if (!query.data) return null;
  return <ReviewForm review={query.data} />;
}

function ReviewForm({ review }: { review: ReviewDetail }) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const noteId = useId();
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
    ).then((done) => {
      if (!done) return;
      clearReviewDraft(tenantId, review.workOrderId);
      setReworking(null);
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
        <div className={styles.column}>
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>Fotos do serviço</h3>
            <span className={styles.hint}>marque as que o cidadão vai ver</span>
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
            // Sem foto, o cidadão não vê o "depois": o aviso oferece devolver pedindo fotos.
            <div className={styles.noPhotos} role="status">
              <p>
                <ImageOff size={18} aria-hidden="true" />
                Sem foto do serviço: o cidadão não vai ver o resultado.
              </p>
              <Button
                variant="secondary"
                size="sm"
                icon={<Undo2 size={16} aria-hidden="true" />}
                disabled={pending}
                onClick={() => setReworking(['new_photos'])}
              >
                Devolver: tirar novas fotos
              </Button>
            </div>
          )}
          {/* O aviso de privacidade só aparece quando há foto para conferir. */}
          {review.pendingPhotos.length > 0 ? (
            <p className={styles.warning}>
              <TriangleAlert size={18} aria-hidden="true" />
              Antes de publicar, confira se nenhuma foto mostra rostos ou placas de carro.
            </p>
          ) : null}
          {/* O "antes": o que os cidadãos relataram, para comparar com o serviço. */}
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>
              {review.citizenReports.length === 1
                ? 'O que o cidadão relatou'
                : 'O que os cidadãos relataram'}
            </h3>
            <span className={styles.hint}>para comparar</span>
          </div>
          <ul className={styles.reports}>
            {review.citizenReports.map((report) => (
              <li key={report.protocol} className={styles.report}>
                {report.photoUrl ? (
                  <img
                    src={report.photoUrl}
                    alt={`Foto do relato ${report.protocol}`}
                    className={styles.thumb}
                  />
                ) : (
                  <span className={styles.noThumb}>
                    <ImageOff size={18} aria-hidden="true" />
                    sem foto
                  </span>
                )}
                <span className={styles.reportText}>
                  <span className={styles.reportDescription}>{report.description}</span>
                  <span className={styles.reportMeta}>
                    {report.protocol} · {formatDayMonth(new Date(report.createdAt))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.column}>
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>Relato do agente</h3>
            <span className={styles.hint}>interno · não é enviado</span>
          </div>
          <p className={styles.agentNote}>{review.agentNote || 'O agente não escreveu relato.'}</p>
          <div className={styles.titleRow}>
            <label htmlFor={noteId} className={styles.sectionTitle}>
              Texto para o cidadão
            </label>
            <span className={styles.hint}>
              {draft?.note ? 'obrigatório · rascunho retomado' : 'obrigatório'}
            </span>
          </div>
          <textarea
            id={noteId}
            className={styles.textarea}
            rows={5}
            maxLength={PUBLIC_NOTE_MAX}
            value={note}
            onChange={(event) => {
              setTouched(true);
              setNote(event.target.value);
            }}
          />
          <div className={styles.noteActions}>
            <p className={styles.help}>
              <Users size={16} aria-hidden="true" />
              {citizensHelp(count)}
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
      </div>
      <footer className={styles.footer}>
        <Button
          variant="secondary"
          icon={<Undo2 size={18} aria-hidden="true" />}
          disabled={pending}
          onClick={() => setReworking([])}
        >
          Devolver ao agente
        </Button>
        <Button
          icon={<Send size={18} aria-hidden="true" />}
          disabled={!validNote || pending}
          onClick={() => setConfirming(true)}
        >
          Publicar para os cidadãos
        </Button>
      </footer>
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
