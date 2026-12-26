import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import App from '../src/App.jsx';
import * as api from '../src/services/api.js';

vi.mock('../src/services/api.js', () => ({
  createGroup: vi.fn(),
  getGroupDetails: vi.fn(),
  registerParticipant: vi.fn(),
  updateParticipant: vi.fn(),
  removeParticipant: vi.fn(),
  executeDraw: vi.fn(),
  exportGroupExcel: vi.fn(),
  downloadExcelTemplate: vi.fn(),
  importGroupExcel: vi.fn(),
  triggerFileDownload: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.useRealTimers();
});

test('App renders landing view, searches group, handles load error, and navigates tutorial', async () => {
  render(<App />);
  expect(screen.getByText('Organiza tu Santa Secreto')).toBeInTheDocument();

  // Empty search does nothing
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(api.getGroupDetails).not.toHaveBeenCalled();

  // Search failing group shows error & Volver al Inicio resets
  api.getGroupDetails.mockRejectedValue(new Error('Grupo no encontrado'));
  fireEvent.change(screen.getByPlaceholderText('ID del Grupo (ej: g-12345)'), {
    target: { value: 'g-bad' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByText(/Grupo no encontrado/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Volver al Inicio' }));
  expect(screen.getByText('Organiza tu Santa Secreto')).toBeInTheDocument();

  // Tutorial navigation from landing without active group
  fireEvent.click(screen.getByRole('button', { name: /¿Cómo funciona\?/ }));
  expect(screen.getByText('Cómo funciona Santa Secreto')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /← Volver al Inicio/ }));
  expect(screen.getByText('Organiza tu Santa Secreto')).toBeInTheDocument();
});

test('App creates group, manages participants (empty -> populated -> edit -> delete -> draw), and renders all statuses', async () => {
  const sampleParticipants = [
    { participant_id: 'p1', name: 'Ana', email: 'an***@b.com', excluded_participant_ids: [] },
    { participant_id: 'p2', name: 'Bob', email: 'bo***@b.com', excluded_participant_ids: ['p1'] },
    { participant_id: 'p3', name: 'Carlos', email: 'ca***@b.com', excluded_participant_ids: ['p1', 'unknown-id'] },
  ];

  let serverGroup = {
    group_id: 'g-1',
    name: 'Familia',
    admin_email: 'ad***@b.com',
    status: 'OPEN',
    participants: [],
  };
  api.getGroupDetails.mockImplementation(async () => ({ ...serverGroup }));

  render(<App />);

  // Open CreateGroupModal from landing and create group
  fireEvent.click(screen.getByRole('button', { name: /Crear un Grupo Navideño/ }));
  fireEvent.change(screen.getByPlaceholderText('Ej: Intercambio Oficina 2026'), { target: { value: 'Familia' } });
  fireEvent.change(screen.getByPlaceholderText('organizador@ejemplo.com'), { target: { value: 'admin@b.com' } });
  fireEvent.change(screen.getByPlaceholderText('Para realizar el sorteo final'), { target: { value: '1234' } });
  api.createGroup.mockResolvedValueOnce({ ...serverGroup });
  fireEvent.submit(screen.getByRole('button', { name: '✨ Crear Grupo' }).closest('form'));

  expect(await screen.findByText('Familia')).toBeInTheDocument();
  expect(screen.getByText(/Aún no hay participantes inscritos/)).toBeInTheDocument();

  // Dismiss toast notification manually
  fireEvent.click(screen.getByRole('button', { name: '×' }));
  expect(screen.queryByText(/¡Grupo creado exitosamente!/)).not.toBeInTheDocument();

  // Register participant from empty-state CTA
  api.registerParticipant.mockResolvedValueOnce({ participant_id: 'p1' });
  serverGroup = { ...serverGroup, participants: sampleParticipants };
  fireEvent.click(screen.getByRole('button', { name: 'Sé el primero en inscribirte' }));
  fireEvent.change(screen.getByPlaceholderText('Ej: Carlos Pérez'), { target: { value: 'Ana' } });
  fireEvent.change(screen.getByPlaceholderText('carlos@ejemplo.com'), { target: { value: 'ana@b.com' } });
  fireEvent.submit(screen.getByRole('button', { name: /Confirmar Inscripción/ }).closest('form'));

  expect(await screen.findByText(/Miembros Inscritos \(3\)/)).toBeInTheDocument();
  expect(screen.getByText('Sin exclusiones')).toBeInTheDocument();
  expect(screen.getByText('1 Exclusión:')).toBeInTheDocument();
  expect(screen.getByText('2 Exclusiónes:')).toBeInTheDocument();
  expect(screen.getByText('unknown-id')).toBeInTheDocument();

  // Edit participant via modal
  api.updateParticipant.mockResolvedValueOnce({ participant_id: 'p1' });
  fireEvent.click(screen.getAllByRole('button', { name: /Editar/ })[0]);
  fireEvent.change(screen.getByPlaceholderText('Ingresa tu PIN personal o la clave del organizador'), {
    target: { value: '1234' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Guardar Cambios/ }).closest('form'));
  expect(await screen.findByText(/¡Datos del participante actualizados correctamente!/)).toBeInTheDocument();

  // Delete participant via modal
  api.removeParticipant.mockResolvedValueOnce(true);
  serverGroup = { ...serverGroup, participants: sampleParticipants.slice(0, 2) };
  fireEvent.click(screen.getByTitle('Eliminar a Carlos'));
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador para confirmar'), {
    target: { value: '1234' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Sí, Eliminar Miembro/ }).closest('form'));
  expect(await screen.findByText(/Miembro "Carlos" eliminado del grupo\./)).toBeInTheDocument();

  // Navigate to Tutorial with activeGroup and return to group
  fireEvent.click(screen.getByRole('button', { name: /Tutorial/ }));
  expect(screen.getByText('Cómo funciona Santa Secreto')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '← Volver al grupo' }));
  expect(await screen.findByText('Familia')).toBeInTheDocument();

  // Open RegisterModal via header button & close it
  fireEvent.click(screen.getByRole('button', { name: /Inscribirme en este Grupo/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

  // Draw partial -> DRAW_PARTIAL banner & retry button
  api.executeDraw.mockResolvedValueOnce({
    status: 'DRAW_PARTIAL',
    emails_sent: 2,
    emails_failed: 1,
    total_participants: 3,
  });
  serverGroup = { ...serverGroup, status: 'DRAW_PARTIAL', participants: sampleParticipants };
  fireEvent.click(screen.getByRole('button', { name: /Realizar Sorteo/ }));
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave creada al registrar el grupo'), {
    target: { value: '1234' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Cerrar Grupo y Enviar Correos/ }).closest('form'));
  expect(await screen.findByText(/Sorteo guardado con envíos pendientes/)).toBeInTheDocument();

  // Retry draw -> CLOSED banner
  api.executeDraw.mockResolvedValueOnce({
    status: 'CLOSED',
    emails_sent: 3,
    emails_failed: 0,
    total_participants: 3,
  });
  serverGroup = { ...serverGroup, status: 'CLOSED', participants: sampleParticipants };
  fireEvent.click(screen.getByRole('button', { name: /Reintentar Envío de Correos/ }));
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave creada al registrar el grupo'), {
    target: { value: '1234' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Reintentar Correos Pendientes/ }).closest('form'));
  expect(await screen.findByText(/¡Sorteo completado con éxito!/)).toBeInTheDocument();
  expect(screen.getByText(/El sorteo fue realizado y los correos han sido enviados/)).toBeInTheDocument();
});

test('App syncs group from ?group= query, hashchange events, DRAWING state, and auto-hides notification', async () => {
  window.history.replaceState(null, '', '/?group=g-query');
  const drawingGroup = {
    group_id: 'g-query',
    name: 'Oficina',
    admin_email: 'ad***@b.com',
    status: 'DRAWING',
    participants: [],
  };
  const timedGroup = {
    group_id: 'g-timed',
    name: 'Timed',
    admin_email: 'a@b.com',
    status: 'OPEN',
    participants: [],
  };
  api.getGroupDetails.mockImplementation(async (id) => (id === 'g-timed' ? timedGroup : drawingGroup));

  render(<App />);
  expect(await screen.findByText('Oficina')).toBeInTheDocument();
  expect(screen.getByText(/El sorteo está en proceso, actualiza en unos segundos/)).toBeInTheDocument();

  // hashchange -> #tutorial
  await act(async () => {
    window.location.hash = 'tutorial';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(screen.getByText('Cómo funciona Santa Secreto')).toBeInTheDocument();

  // Notification auto-hide timer coverage
  vi.useFakeTimers();
  api.createGroup.mockResolvedValueOnce(timedGroup);
  fireEvent.click(screen.getByRole('button', { name: /Crear un Grupo Navideño/ }));
  fireEvent.change(screen.getByPlaceholderText('Ej: Intercambio Oficina 2026'), { target: { value: 'Timed' } });
  fireEvent.change(screen.getByPlaceholderText('organizador@ejemplo.com'), { target: { value: 'a@b.com' } });
  fireEvent.change(screen.getByPlaceholderText('Para realizar el sorteo final'), { target: { value: '1234' } });
  await act(async () => {
    fireEvent.submit(screen.getByRole('button', { name: '✨ Crear Grupo' }).closest('form'));
  });
  expect(screen.getByText(/¡Grupo creado exitosamente!/)).toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(4500);
  });
  expect(screen.queryByText(/¡Grupo creado exitosamente!/)).not.toBeInTheDocument();
});

test('App opens Excel import from empty OPEN group and Excel export from CLOSED group', async () => {
  let serverGroup = {
    group_id: 'g-xl',
    name: 'Navidad Excel',
    admin_email: 'ad***@b.com',
    status: 'OPEN',
    participants: [],
  };
  api.getGroupDetails.mockImplementation(async () => ({ ...serverGroup }));
  window.location.hash = 'g-xl';

  render(<App />);
  expect(await screen.findByText('Navidad Excel')).toBeInTheDocument();

  // Open ImportExcelModal from empty-state CTA and import 3 participants
  fireEvent.click(screen.getByRole('button', { name: /Importar desde Excel/ }));
  const file = new File(['xlsx'], '2026.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  fireEvent.change(screen.getByLabelText(/Archivo Excel/), { target: { files: [file] } });
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador'), {
    target: { value: '1234' },
  });
  api.importGroupExcel.mockResolvedValueOnce({
    message: 'Se importaron 3 participantes (3 nuevos, 0 actualizados).',
    created_count: 3,
    updated_count: 0,
    total_imported: 3,
  });
  serverGroup = {
    ...serverGroup,
    status: 'CLOSED',
    participants: [
      { participant_id: 'p1', name: 'Ana', email: 'an***@b.com', excluded_participant_ids: ['p2'] },
      { participant_id: 'p2', name: 'Bob', email: 'bo***@b.com', excluded_participant_ids: ['p3'] },
      { participant_id: 'p3', name: 'Carlos', email: 'ca***@b.com', excluded_participant_ids: ['p1'] },
    ],
  };
  fireEvent.submit(screen.getByRole('button', { name: /Importar Participantes/ }).closest('form'));

  expect(await screen.findByText(/Se importaron 3 participantes/)).toBeInTheDocument();
  expect(await screen.findByText(/Miembros Inscritos \(3\)/)).toBeInTheDocument();

  // Export Excel from CLOSED group
  const blob = new Blob(['out']);
  api.exportGroupExcel.mockResolvedValueOnce({ blob, filename: 'Navidad_Excel_participantes.xlsx' });
  fireEvent.click(screen.getByRole('button', { name: /Exportar Excel/ }));
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador para descargar'), {
    target: { value: '1234' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Descargar .xlsx/ }).closest('form'));

  expect(await screen.findByText(/Excel descargado: Navidad_Excel_participantes.xlsx/)).toBeInTheDocument();
  expect(api.triggerFileDownload).toHaveBeenCalledWith(blob, 'Navidad_Excel_participantes.xlsx');
});
