import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import TutorialPage from '../src/components/TutorialPage.jsx';

test('TutorialPage handles role tabs, FAQ accordion, and navigation CTAs without activeGroup', () => {
  const onBackHome = vi.fn();
  const onBackToGroup = vi.fn();
  const onCreateClick = vi.fn();

  render(
    <TutorialPage
      onBackHome={onBackHome}
      onBackToGroup={onBackToGroup}
      onCreateClick={onCreateClick}
      activeGroup={null}
    />,
  );

  expect(screen.getByText('Cómo funciona Santa Secreto')).toBeInTheDocument();
  expect(screen.getByText(/Crea el grupo y guarda tu PIN de Administrador/)).toBeInTheDocument();

  // Switch to participant tab and back
  fireEvent.click(screen.getByRole('tab', { name: /Soy Participante/ }));
  expect(screen.getByText(/Entra al grupo del intercambio/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Soy Organizador/ }));
  expect(screen.getByText(/Crea el grupo y guarda tu PIN de Administrador/)).toBeInTheDocument();

  // FAQ 0 starts open; clicking it closes it, clicking FAQ 1 opens FAQ 1
  const faqButtons = screen.getAllByRole('button', { expanded: true });
  expect(faqButtons).toHaveLength(1);
  fireEvent.click(faqButtons[0]);
  expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: /¿Cuántos participantes se necesitan/ }));
  expect(screen.getByText(/Se requieren al menos 3 participantes inscritos/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Volver al Inicio/ }));
  fireEvent.click(screen.getByRole('button', { name: /Ir al Inicio/ }));
  expect(onBackHome).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: /Crear un Grupo Navideño/ }));
  expect(onCreateClick).toHaveBeenCalledTimes(1);
});

test('TutorialPage renders back-to-group CTAs when activeGroup is present', () => {
  const onBackToGroup = vi.fn();
  render(
    <TutorialPage
      onBackHome={vi.fn()}
      onBackToGroup={onBackToGroup}
      onCreateClick={vi.fn()}
      activeGroup={{ group_id: 'g-1', name: 'Familia 2026' }}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: /Volver al grupo “Familia 2026”/ }));
  fireEvent.click(screen.getByRole('button', { name: '← Volver al grupo' }));
  expect(onBackToGroup).toHaveBeenCalledTimes(2);
});
