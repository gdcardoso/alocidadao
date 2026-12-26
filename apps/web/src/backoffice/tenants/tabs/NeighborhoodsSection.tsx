import { type NeighborhoodsSummary } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Map as MapIcon, RotateCcw, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { ConfirmDialog } from '../../../ui/ConfirmDialog';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import cardStyles from '../NewTenantPage.module.css';
import type { TenantTabProps } from '../tenant-tabs';
import styles from './ContractTab.module.css';

const FORMAT_MESSAGE =
  'O arquivo precisa ser GeoJSON com um polígono por bairro e o nome em nome ou name.';

function countText(summary: NeighborhoodsSummary): string {
  if (summary.source === null) return 'Nenhum bairro carregado.';
  const origin = summary.source === 'tenant' ? 'enviados pela prefeitura' : 'malha do IBGE';
  return `${summary.count} ${summary.count === 1 ? 'bairro' : 'bairros'} · ${origin}`;
}

/**
 * Bairros da prefeitura (malha do IBGE ou arquivo enviado), em Configuração › Parâmetros. Antes
 * ficavam na aba Contrato, onde ninguém procurava (A292).
 */
export function NeighborhoodsSection({ tenant, isAdmin }: TenantTabProps) {
  const { session } = useSession();
  const toast = useToast();
  const queryClient = useQueryClient();
  const ids = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const neighborhoodsKey = ['backoffice', 'tenant', tenant.id, 'neighborhoods'];
  const neighborhoods = useQuery({
    queryKey: neighborhoodsKey,
    queryFn: () => session.withAuth(() => api.backofficeNeighborhoods(tenant.id)),
  });

  const upload = useMutation({
    mutationFn: (geojson: unknown) =>
      session.withAuth(() => api.backofficePutNeighborhoods(tenant.id, geojson)),
    onSuccess: (summary) => {
      queryClient.setQueryData(neighborhoodsKey, summary);
      toast.show(`Bairros carregados: ${summary.count}.`);
    },
    onError: (error) => {
      if (errorCode(error) === 'invalid_neighborhoods') setFileError(FORMAT_MESSAGE);
      else toast.show(generalErrorMessage(error));
    },
  });

  const reset = useMutation({
    mutationFn: () => session.withAuth(() => api.backofficeResetNeighborhoods(tenant.id)),
    onSuccess: (summary) => {
      setConfirmingReset(false);
      queryClient.setQueryData(neighborhoodsKey, summary);
      toast.show('A prefeitura voltou para a malha do IBGE.');
    },
    onError: (error) => {
      setConfirmingReset(false);
      toast.show(generalErrorMessage(error));
    },
  });

  async function chooseFile(file: File | undefined) {
    setFileError(null);
    if (!file) return;
    let geojson: unknown;
    try {
      geojson = JSON.parse(await file.text());
    } catch {
      setFileError(FORMAT_MESSAGE);
      return;
    }
    upload.mutate(geojson);
  }

  const summary = neighborhoods.data;

  return (
    <>
      <section className={cardStyles.card} aria-labelledby={`${ids}-hoods`}>
        <h2 id={`${ids}-hoods`} className={cardStyles.cardTitle}>
          <MapIcon size={18} aria-hidden />
          Bairros
        </h2>
        {summary ? <p className={styles.summary}>{countText(summary)}</p> : null}
        {fileError ? (
          <p className={fields.error} role="alert">
            {fileError}
          </p>
        ) : null}
        {isAdmin ? (
          <div className={styles.buttons}>
            <Button
              variant="secondary"
              size="md"
              icon={<Upload size={16} aria-hidden />}
              disabled={upload.isPending}
              onClick={() => fileInput.current?.click()}
            >
              Carregar arquivo de bairros
            </Button>
            {summary?.source === 'tenant' ? (
              <Button
                variant="secondary"
                size="md"
                icon={<RotateCcw size={16} aria-hidden />}
                onClick={() => setConfirmingReset(true)}
              >
                Voltar para a malha do IBGE
              </Button>
            ) : null}
            <input
              ref={fileInput}
              type="file"
              accept=".geojson,.json,application/geo+json,application/json"
              className={styles.hidden}
              aria-label="Arquivo de bairros"
              onChange={(event) => {
                const input = event.target;
                const file = input.files?.[0];
                void chooseFile(file).finally(() => {
                  input.value = '';
                });
              }}
            />
          </div>
        ) : null}
      </section>

      {confirmingReset ? (
        <ConfirmDialog
          title="Voltar para a malha do IBGE?"
          text="Os bairros enviados pela prefeitura são apagados e as ocorrências são recalculadas."
          confirmLabel="Voltar para a malha do IBGE"
          tone="danger"
          pending={reset.isPending}
          onConfirm={() => reset.mutate()}
          onClose={() => setConfirmingReset(false)}
        />
      ) : null}
    </>
  );
}
