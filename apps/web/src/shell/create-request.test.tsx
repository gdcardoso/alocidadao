import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useCreateRequest, withCreateRequest } from './create-request';

/** Conta os pedidos atendidos e as trocas de URL (cada navegação gera um `location.key` novo). */
function Probe() {
  const [opened, setOpened] = useState(0);
  useCreateRequest(() => setOpened((n) => n + 1));
  const location = useLocation();
  const navigate = useNavigate();
  const [keys, setKeys] = useState<string[]>([]);
  if (keys.at(-1) !== location.key) setKeys([...keys, location.key]);
  return (
    <>
      <p>abertos: {opened}</p>
      <p>busca: [{location.search}]</p>
      <p>urls: {keys.length}</p>
      <button onClick={() => void navigate(-1)}>voltar</button>
      <button onClick={() => void navigate('/equipes?equipe=abc&cadastrar=1')}>de novo</button>
    </>
  );
}

function renderAt(entries: string[]) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Probe />
    </MemoryRouter>,
  );
}

describe('withCreateRequest', () => {
  it('acrescenta o pedido e mantém a busca do caminho', () => {
    expect(withCreateRequest('/equipes')).toBe('/equipes?cadastrar=1');
    expect(withCreateRequest('/equipes?equipe=abc')).toBe('/equipes?equipe=abc&cadastrar=1');
  });
});

describe('useCreateRequest', () => {
  it('atende o pedido uma vez e tira o parâmetro sem nova entrada no histórico', async () => {
    renderAt(['/inicio', '/equipes?equipe=abc&cadastrar=1']);

    expect(await screen.findByText('busca: [?equipe=abc]')).toBeInTheDocument();
    expect(screen.getByText('abertos: 1')).toBeInTheDocument();
    // Uma troca de URL só (a limpeza), e voltar sai da página: a entrada foi trocada, não somada.
    expect(screen.getByText('urls: 2')).toBeInTheDocument();
    act(() => screen.getByText('voltar').click());
    expect(await screen.findByText('busca: []')).toBeInTheDocument();
    expect(screen.getByText('abertos: 1')).toBeInTheDocument();
  });

  it('atende um pedido novo na mesma página, sem remontar', async () => {
    renderAt(['/equipes?cadastrar=1']);
    expect(await screen.findByText('busca: []')).toBeInTheDocument();

    act(() => screen.getByText('de novo').click());
    expect(await screen.findByText('busca: [?equipe=abc]')).toBeInTheDocument();
    expect(screen.getByText('abertos: 2')).toBeInTheDocument();
  });

  it('sem o parâmetro não abre nada e não mexe na URL', () => {
    renderAt(['/equipes?equipe=abc']);
    expect(screen.getByText('abertos: 0')).toBeInTheDocument();
    expect(screen.getByText('busca: [?equipe=abc]')).toBeInTheDocument();
    expect(screen.getByText('urls: 1')).toBeInTheDocument();
  });
});
