import type { CitizenReport } from '@alocidadao/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CitizenReports } from './CitizenReports';

const report: CitizenReport = {
  protocol: '2026-000123',
  description: 'Buraco grande',
  createdAt: '2026-10-20T15:00:00.000Z',
  photoUrl: null,
  problem: { name: 'Tapa-buraco', other: false },
  answers: [{ label: 'Tem sinalização?', type: 'yes_no', display: 'Não', risk: false }],
  anonymous: false,
};

describe('CitizenReports', () => {
  it('mostra o problema, as respostas e o anonimato', () => {
    render(
      <CitizenReports
        reports={[report, { ...report, protocol: '2026-000124', anonymous: true }]}
        hint="para comparar"
      />,
    );
    expect(screen.getAllByText('Tapa-buraco')).toHaveLength(2);
    expect(screen.getAllByText('Tem sinalização?')).toHaveLength(2);
    expect(screen.getByText(/2026-000124 · .* · Cidadão anônimo/)).toBeInTheDocument();
    expect(screen.getAllByText(/Cidadão anônimo/)).toHaveLength(1);
  });
});
