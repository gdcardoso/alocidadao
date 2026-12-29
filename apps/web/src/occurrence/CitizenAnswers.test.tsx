import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CitizenAnswers } from './CitizenAnswers';

describe('CitizenAnswers', () => {
  it('mostra o problema e as respostas; só a de risco diz "indica risco"', () => {
    render(
      <CitizenAnswers
        problem={{ name: 'Tapa-buraco', other: false }}
        answers={[
          { label: 'No meio da pista?', type: 'yes_no', display: 'Sim', risk: true },
          { label: 'Já causou acidente?', type: 'yes_no', display: 'Não', risk: false },
          { label: 'Quantidade estimada', type: 'number', display: '2', risk: false },
        ]}
      />,
    );
    expect(screen.getByLabelText('Respostas do cidadão')).toBeInTheDocument();
    expect(screen.getByText('Tapa-buraco')).toBeInTheDocument();
    expect(screen.getAllByText(/indica risco/)).toHaveLength(1);
    expect(screen.getByText('Já causou acidente?')).toBeInTheDocument();
    expect(screen.getByText('Não')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('sem problema nem respostas diz "Sem respostas"', () => {
    render(<CitizenAnswers answers={[]} />);
    expect(screen.getByText('Sem respostas')).toBeInTheDocument();
  });
});
