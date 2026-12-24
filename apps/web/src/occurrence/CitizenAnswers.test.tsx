import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CitizenAnswers } from './CitizenAnswers';

const pista = { questionId: 'b1111111-1111-4111-8111-111111111111', text: 'No meio da pista?' };

describe('CitizenAnswers (#11)', () => {
  it('lista pergunta e resposta, com rótulo, e só o Sim de risco diz "indica risco"', () => {
    render(
      <CitizenAnswers
        answers={[
          { ...pista, risk: true, answer: true },
          {
            questionId: 'b2222222-2222-4222-8222-222222222222',
            text: 'Já causou acidente?',
            risk: true,
            answer: false,
          },
        ]}
      />,
    );
    expect(screen.getByLabelText('Respostas do cidadão')).toBeInTheDocument();
    expect(screen.getAllByText(/indica risco/)).toHaveLength(1);
    expect(screen.getByText('Já causou acidente?')).toBeInTheDocument();
    expect(screen.getByText('Não')).toBeInTheDocument();
  });

  it('sem respostas diz "Sem respostas"', () => {
    render(<CitizenAnswers answers={null} />);
    expect(screen.getByText('Sem respostas')).toBeInTheDocument();
  });
});
