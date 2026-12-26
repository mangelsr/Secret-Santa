import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

import * as api from '../src/services/api.js';
import Navbar from '../src/components/Navbar.jsx';
import CreateGroupModal from '../src/components/CreateGroupModal.jsx';
import RegisterModal from '../src/components/RegisterModal.jsx';
import EditParticipantModal from '../src/components/EditParticipantModal.jsx';
import DeleteParticipantModal from '../src/components/DeleteParticipantModal.jsx';
import AdminDrawModal from '../src/components/AdminDrawModal.jsx';
import ExportExcelModal from '../src/components/ExportExcelModal.jsx';
import ImportExcelModal from '../src/components/ImportExcelModal.jsx';

vi.mock('../src/services/api.js', () => ({
  createGroup: vi.fn(),
  registerParticipant: vi.fn(),
  updateParticipant: vi.fn(),
  removeParticipant: vi.fn(),
  executeDraw: vi.fn(),
  getGroupDetails: vi.fn(),
  exportGroupExcel: vi.fn(),
  downloadExcelTemplate: vi.fn(),
  importGroupExcel: vi.fn(),
  triggerFileDownload: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

test('Navbar renders actions, active tutorial state, and copies group link', () => {
  const onCreateClick = vi.fn();
  const onTutorialClick = vi.fn();
  const onHomeClick = vi.fn();
  const writeText = vi.fn();
  Object.assign(navigator, { clipboard: { writeText } });
  const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

  const { rerender } = render(
    <Navbar
      onCreateClick={onCreateClick}
      onTutorialClick={onTutorialClick}
      onHomeClick={onHomeClick}
      currentGroup={{ group_id: 'g-1', name: 'Navidad' }}
      isTutorial={false}
    />,
  );

  fireEvent.click(screen.getByText('Santa Secreto'));
  expect(onHomeClick).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: /Copiar Enlace/ }));
  expect(writeText).toHaveBeenCalledWith(window.location.href);
  expect(alertSpy).toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /Tutorial/ }));
  expect(onTutorialClick).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: /Crear Nuevo Grupo/ }));
  expect(onCreateClick).toHaveBeenCalledTimes(1);

  // When isTutorial is true, Copy Link disappears and Tutorial button gets active class
  rerender(
    <Navbar
      onCreateClick={onCreateClick}
      onTutorialClick={onTutorialClick}
      onHomeClick={onHomeClick}
      currentGroup={{ group_id: 'g-1', name: 'Navidad' }}
      isTutorial={true}
    />,
  );
  expect(screen.queryByRole('button', { name: /Copiar Enlace/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Tutorial/ })).toHaveClass('btn-nav-active');
  alertSpy.mockRestore();
});

test('CreateGroupModal submits, shows errors, and closes cleanly', async () => {
  const onClose = vi.fn();
  const onGroupCreated = vi.fn();

  const { rerender, container } = render(
    <CreateGroupModal isOpen={false} onClose={onClose} onGroupCreated={onGroupCreated} />,
  );
  expect(container.firstChild).toBeNull();

  rerender(<CreateGroupModal isOpen={true} onClose={onClose} onGroupCreated={onGroupCreated} />);

  fireEvent.change(screen.getByPlaceholderText('Ej: Intercambio Oficina 2026'), {
    target: { value: 'Familia' },
  });
  fireEvent.change(screen.getByPlaceholderText('organizador@ejemplo.com'), {
    target: { value: 'admin@example.com' },
  });
  fireEvent.change(screen.getByPlaceholderText('Para realizar el sorteo final'), {
    target: { value: '1234' },
  });

  api.createGroup.mockRejectedValueOnce(new Error('Fallo al crear'));
  fireEvent.submit(screen.getByRole('button', { name: /Crear Grupo/ }).closest('form'));
  expect(await screen.findByText('Fallo al crear')).toBeInTheDocument();

  // Close clears error and ignores inner modal click propagation
  fireEvent.click(screen.getByText('🎄 Crear Grupo Navideño'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Fallo al crear')).not.toBeInTheDocument();

  // Successful submit
  api.createGroup.mockResolvedValueOnce({ group_id: 'g-99', name: 'Familia', status: 'OPEN' });
  fireEvent.submit(screen.getByRole('button', { name: /Crear Grupo/ }).closest('form'));
  await waitFor(() => {
    expect(onGroupCreated).toHaveBeenCalledWith({ group_id: 'g-99', name: 'Familia', status: 'OPEN' });
  });
  expect(onClose).toHaveBeenCalledTimes(2);
});

test('RegisterModal handles empty list, exclusion toggling, submit success, and errors', async () => {
  const onClose = vi.fn();
  const onRegistered = vi.fn();

  const { rerender, container } = render(
    <RegisterModal
      isOpen={false}
      onClose={onClose}
      groupId="g-1"
      existingParticipants={[]}
      onParticipantRegistered={onRegistered}
    />,
  );
  expect(container.firstChild).toBeNull();

  rerender(
    <RegisterModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      existingParticipants={[]}
      onParticipantRegistered={onRegistered}
    />,
  );
  expect(screen.getByText(/Eres el primero en registrarte/)).toBeInTheDocument();

  rerender(
    <RegisterModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      existingParticipants={[{ participant_id: 'p-1', name: 'Ana' }]}
      onParticipantRegistered={onRegistered}
    />,
  );

  fireEvent.change(screen.getByPlaceholderText('Ej: Carlos Pérez'), { target: { value: 'Luis' } });
  fireEvent.change(screen.getByPlaceholderText('carlos@ejemplo.com'), { target: { value: 'luis@example.com' } });
  fireEvent.change(screen.getByPlaceholderText('Ej: 1234 (opcional)'), { target: { value: '5678' } });

  // Toggle exclusion on then off then on
  fireEvent.click(screen.getByText(/Ana/));
  expect(screen.getByText(/🚫 Ana/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/🚫 Ana/));
  expect(screen.getByText(/👤 Ana/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/👤 Ana/));

  api.registerParticipant.mockRejectedValueOnce(new Error('Correo duplicado'));
  fireEvent.submit(screen.getByRole('button', { name: /Confirmar Inscripción/ }).closest('form'));
  expect(await screen.findByText('Correo duplicado')).toBeInTheDocument();

  api.registerParticipant.mockResolvedValueOnce({ participant_id: 'p-2' });
  fireEvent.submit(screen.getByRole('button', { name: /Confirmar Inscripción/ }).closest('form'));
  await waitFor(() => {
    expect(api.registerParticipant).toHaveBeenLastCalledWith(
      'g-1',
      'Luis',
      'luis@example.com',
      ['p-1'],
      '5678',
    );
    expect(onRegistered).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Clicking inner content does not close; clicking overlay closes
  fireEvent.click(screen.getByText('🎁 Registrarse en el Grupo'));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(container.querySelector('.modal-overlay'));
  expect(onClose).toHaveBeenCalledTimes(2);
});

test('EditParticipantModal updates participant, toggles exclusions, and handles errors', async () => {
  const onClose = vi.fn();
  const onUpdated = vi.fn();
  const alice = { participant_id: 'p-1', name: 'Alice', email: 'al***@b.com', excluded_participant_ids: ['p-2'] };
  const bob = { participant_id: 'p-2', name: 'Bob', email: 'bo***@b.com', excluded_participant_ids: [] };

  const { rerender, container } = render(
    <EditParticipantModal
      isOpen={false}
      onClose={onClose}
      groupId="g-1"
      participant={alice}
      allParticipants={[alice]}
      onParticipantUpdated={onUpdated}
    />,
  );
  expect(container.firstChild).toBeNull();

  // Only alice -> no other participants message
  rerender(
    <EditParticipantModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      participant={alice}
      allParticipants={[alice]}
      onParticipantUpdated={onUpdated}
    />,
  );
  expect(screen.getByText(/No hay otros participantes/)).toBeInTheDocument();

  // With bob present
  rerender(
    <EditParticipantModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      participant={alice}
      allParticipants={[alice, bob]}
      onParticipantUpdated={onUpdated}
    />,
  );

  // Toggle Bob off and back on
  fireEvent.click(screen.getByText(/🚫 Bob/));
  expect(screen.getByText(/👤 Bob/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/👤 Bob/));

  fireEvent.change(screen.getByPlaceholderText('Ej: Carlos Pérez'), { target: { value: 'Alice New' } });
  fireEvent.change(screen.getByPlaceholderText('Ingresa tu PIN personal o la clave del organizador'), {
    target: { value: 'pin123' },
  });

  api.updateParticipant.mockRejectedValueOnce(new Error('PIN incorrecto'));
  fireEvent.submit(screen.getByRole('button', { name: /Guardar Cambios/ }).closest('form'));
  expect(await screen.findByText(/PIN incorrecto/)).toBeInTheDocument();

  api.updateParticipant.mockResolvedValueOnce({ participant_id: 'p-1' });
  fireEvent.submit(screen.getByRole('button', { name: /Guardar Cambios/ }).closest('form'));
  await waitFor(() => {
    expect(api.updateParticipant).toHaveBeenLastCalledWith('g-1', 'p-1', 'Alice New', null, ['p-2'], 'pin123');
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Also test with new email & overlay close
  fireEvent.change(screen.getByPlaceholderText('Dejar vacío para conservar el actual'), {
    target: { value: 'alice2@example.com' },
  });
  api.updateParticipant.mockResolvedValueOnce({ participant_id: 'p-1' });
  fireEvent.submit(screen.getByRole('button', { name: /Guardar Cambios/ }).closest('form'));
  await waitFor(() => {
    expect(api.updateParticipant).toHaveBeenLastCalledWith(
      'g-1',
      'p-1',
      'Alice New',
      'alice2@example.com',
      ['p-2'],
      'pin123',
    );
  });

  fireEvent.click(screen.getByText('Editar Datos del Miembro'));
  fireEvent.click(container.querySelector('.modal-overlay'));
  expect(onClose).toHaveBeenCalledTimes(3);
});

test('DeleteParticipantModal confirms deletion, shows error, and resets on close', async () => {
  const onClose = vi.fn();
  const onDeleted = vi.fn();
  const participant = { participant_id: 'p-1', name: 'Bob', email: 'bo***@b.com' };

  const { rerender, container } = render(
    <DeleteParticipantModal
      isOpen={false}
      onClose={onClose}
      groupId="g-1"
      participant={participant}
      onParticipantDeleted={onDeleted}
    />,
  );
  expect(container.firstChild).toBeNull();

  rerender(
    <DeleteParticipantModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      participant={participant}
      onParticipantDeleted={onDeleted}
    />,
  );

  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador para confirmar'), {
    target: { value: 'wrong' },
  });
  api.removeParticipant.mockRejectedValueOnce(new Error('Clave inválida'));
  fireEvent.submit(screen.getByRole('button', { name: /Sí, Eliminar Miembro/ }).closest('form'));
  expect(await screen.findByText(/Clave inválida/)).toBeInTheDocument();

  // Inner modal click does not close; Cancel resets & closes
  fireEvent.click(screen.getByText('Confirmar Eliminación'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(onClose).toHaveBeenCalledTimes(1);

  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador para confirmar'), {
    target: { value: 'admin123' },
  });
  api.removeParticipant.mockResolvedValueOnce(true);
  fireEvent.submit(screen.getByRole('button', { name: /Sí, Eliminar Miembro/ }).closest('form'));
  await waitFor(() => {
    expect(api.removeParticipant).toHaveBeenLastCalledWith('g-1', 'p-1', 'admin123');
    expect(onDeleted).toHaveBeenCalledWith(participant);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

test('AdminDrawModal handles OPEN and DRAW_PARTIAL retry modes, errors, and closing', async () => {
  const onClose = vi.fn();
  const onDrawSuccess = vi.fn();

  const { rerender, container } = render(
    <AdminDrawModal
      isOpen={false}
      onClose={onClose}
      groupId="g-1"
      groupStatus="OPEN"
      onDrawSuccess={onDrawSuccess}
    />,
  );
  expect(container.firstChild).toBeNull();

  rerender(
    <AdminDrawModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      groupStatus="OPEN"
      onDrawSuccess={onDrawSuccess}
    />,
  );
  expect(screen.getByText('🎲 Realizar Sorteo Final')).toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave creada al registrar el grupo'), {
    target: { value: 'bad' },
  });
  api.executeDraw.mockRejectedValueOnce(new Error('Faltan participantes'));
  fireEvent.submit(screen.getByRole('button', { name: /Cerrar Grupo y Enviar Correos/ }).closest('form'));
  expect(await screen.findByText('Faltan participantes')).toBeInTheDocument();

  fireEvent.click(screen.getByText('🎲 Realizar Sorteo Final'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(onClose).toHaveBeenCalledTimes(1);

  // Retry mode
  rerender(
    <AdminDrawModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      groupStatus="DRAW_PARTIAL"
      onDrawSuccess={onDrawSuccess}
    />,
  );
  expect(screen.getByText('🔁 Reintentar Envío de Correos')).toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave creada al registrar el grupo'), {
    target: { value: 'admin123' },
  });
  api.executeDraw.mockResolvedValueOnce({ status: 'CLOSED', emails_sent: 3, total_participants: 3 });
  fireEvent.submit(screen.getByRole('button', { name: /Reintentar Correos Pendientes/ }).closest('form'));
  await waitFor(() => {
    expect(api.executeDraw).toHaveBeenLastCalledWith('g-1', 'admin123');
    expect(onDrawSuccess).toHaveBeenCalledWith({ status: 'CLOSED', emails_sent: 3, total_participants: 3 });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

test('ExportExcelModal renders OPEN and CLOSED descriptions, handles errors, and downloads file', async () => {
  const onClose = vi.fn();
  const onExportSuccess = vi.fn();

  const { rerender, container } = render(
    <ExportExcelModal
      isOpen={false}
      onClose={onClose}
      groupId="g-1"
      groupName="Navidad 2026"
      groupStatus="OPEN"
      onExportSuccess={onExportSuccess}
    />,
  );
  expect(container.firstChild).toBeNull();

  rerender(
    <ExportExcelModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      groupName="Navidad 2026"
      groupStatus="OPEN"
      onExportSuccess={onExportSuccess}
    />,
  );
  expect(screen.getByText(/participantes actuales de/)).toBeInTheDocument();

  rerender(
    <ExportExcelModal
      isOpen={true}
      onClose={onClose}
      groupId="g-1"
      groupName="Navidad 2026"
      groupStatus="CLOSED"
      onExportSuccess={onExportSuccess}
    />,
  );
  expect(screen.getByText(/y el amigo secreto asignado en este sorteo/)).toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador para descargar'), {
    target: { value: 'wrong' },
  });
  api.exportGroupExcel.mockRejectedValueOnce(new Error('Clave incorrecta'));
  fireEvent.submit(screen.getByRole('button', { name: /Descargar .xlsx/ }).closest('form'));
  expect(await screen.findByText(/Clave incorrecta/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(onClose).toHaveBeenCalledTimes(1);

  const blob = new Blob(['data']);
  api.exportGroupExcel.mockResolvedValueOnce({ blob, filename: 'Navidad_2026_participantes.xlsx' });
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador para descargar'), {
    target: { value: 'admin123' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Descargar .xlsx/ }).closest('form'));

  await waitFor(() => {
    expect(api.exportGroupExcel).toHaveBeenLastCalledWith('g-1', 'admin123');
    expect(api.triggerFileDownload).toHaveBeenCalledWith(blob, 'Navidad_2026_participantes.xlsx');
    expect(onExportSuccess).toHaveBeenCalledWith('Navidad_2026_participantes.xlsx');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

test('ImportExcelModal validates file, downloads template, and submits Excel upload', async () => {
  const onClose = vi.fn();
  const onImportSuccess = vi.fn();

  const { rerender, container } = render(
    <ImportExcelModal
      isOpen={false}
      onClose={onClose}
      groupId="g-2"
      onImportSuccess={onImportSuccess}
    />,
  );
  expect(container.firstChild).toBeNull();

  rerender(
    <ImportExcelModal
      isOpen={true}
      onClose={onClose}
      groupId="g-2"
      onImportSuccess={onImportSuccess}
    />,
  );

  // Submit without file shows validation error
  fireEvent.change(screen.getByPlaceholderText('Ingresa la clave del organizador'), {
    target: { value: 'admin123' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Importar Participantes/ }).closest('form'));
  expect(await screen.findByText(/Selecciona un archivo Excel/)).toBeInTheDocument();

  // Download template
  const tplBlob = new Blob(['tpl']);
  api.downloadExcelTemplate.mockResolvedValueOnce({ blob: tplBlob, filename: 'plantilla-santa-secreto.xlsx' });
  fireEvent.click(screen.getByRole('button', { name: /Descargar plantilla de ejemplo/ }));
  await waitFor(() => {
    expect(api.triggerFileDownload).toHaveBeenCalledWith(tplBlob, 'plantilla-santa-secreto.xlsx');
  });

  // Select file & handle backend error then success
  const file = new File(['excel'], 'familia.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  fireEvent.change(screen.getByLabelText(/Archivo Excel/), { target: { files: [file] } });
  expect(screen.getByText(/familia.xlsx/)).toBeInTheDocument();

  api.importGroupExcel.mockRejectedValueOnce(new Error('Columna faltante'));
  fireEvent.submit(screen.getByRole('button', { name: /Importar Participantes/ }).closest('form'));
  expect(await screen.findByText(/Columna faltante/)).toBeInTheDocument();

  api.importGroupExcel.mockResolvedValueOnce({
    message: 'Se importaron 4 participantes (4 nuevos, 0 actualizados).',
    created_count: 4,
    updated_count: 0,
    total_imported: 4,
  });
  fireEvent.submit(screen.getByRole('button', { name: /Importar Participantes/ }).closest('form'));
  await waitFor(() => {
    expect(api.importGroupExcel).toHaveBeenLastCalledWith('g-2', file, 'admin123');
    expect(onImportSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ created_count: 4, total_imported: 4 }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
