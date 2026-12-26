const API_BASE_URL = import.meta.env?.VITE_API_URL || 'http://localhost:8000/api/v1';

/**
 * Creates a new Christmas Secret Santa group.
 */
export async function createGroup(name, adminEmail, adminPasscode) {
  const response = await fetch(`${API_BASE_URL}/groups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, admin_email: adminEmail, admin_passcode: adminPasscode })
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.detail || 'Error al crear el grupo');
  }
  return await response.json();
}

/**
 * Fetches group metadata and public participant list.
 */
export async function getGroupDetails(groupId) {
  const response = await fetch(`${API_BASE_URL}/groups/${groupId}`);
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.detail || 'Grupo no encontrado');
  }
  return await response.json();
}

/**
 * Registers a new participant specifying historical gift exclusions and optional personal edit PIN.
 */
export async function registerParticipant(groupId, name, email, excludedParticipantIds, editPasscode = '') {
  const payload = {
    name,
    email,
    excluded_participant_ids: excludedParticipantIds
  };
  if (editPasscode && editPasscode.trim()) {
    payload.edit_passcode = editPasscode.trim();
  }

  const response = await fetch(`${API_BASE_URL}/groups/${groupId}/participants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.detail || 'Error al inscribirse');
  }
  return await response.json();
}

/**
 * Updates an existing participant's name, email, or exclusions (requires Admin Passcode or personal edit PIN).
 */
export async function updateParticipant(groupId, participantId, name, email, excludedParticipantIds, passcode) {
  const headers = { 'Content-Type': 'application/json' };
  if (passcode) {
    headers['X-Admin-Passcode'] = passcode;
  }
  const response = await fetch(`${API_BASE_URL}/groups/${groupId}/participants/${participantId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      name,
      email,
      excluded_participant_ids: excludedParticipantIds
    })
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.detail || 'Error al actualizar participante');
  }
  return await response.json();
}


/**
 * Triggers the Secret Santa draw and dispatches email notifications via AWS SES.
 */
export async function executeDraw(groupId, adminPasscode) {
  const response = await fetch(`${API_BASE_URL}/groups/${groupId}/draw`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ admin_passcode: adminPasscode })
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.detail || 'Error al ejecutar el sorteo');
  }
  return await response.json();
}

/**
 * Removes a participant from an open group (Admin action).
 */
export async function removeParticipant(groupId, participantId, adminPasscode) {
  const headers = {};
  if (adminPasscode) {
    headers['X-Admin-Passcode'] = adminPasscode;
  }
  const response = await fetch(`${API_BASE_URL}/groups/${groupId}/participants/${participantId}`, {
    method: 'DELETE',
    headers
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.detail || 'Error al eliminar participante');
  }
  return true;
}

function extractFilename(response, fallback) {
  const disposition = response.headers?.get?.('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";\n]+)"?/i);
  return match?.[1] || fallback;
}

/**
 * Triggers a browser file download for a Blob.
 */
export function triggerFileDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exports group participants, real emails, and exclusions (including this year's draw assignment) as an .xlsx file.
 */
export async function exportGroupExcel(groupId, adminPasscode) {
  const headers = {};
  if (adminPasscode) {
    headers['X-Admin-Passcode'] = adminPasscode;
  }
  const response = await fetch(`${API_BASE_URL}/groups/${groupId}/export`, {
    method: 'GET',
    headers
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || 'Error al exportar el archivo Excel');
  }
  return {
    blob: await response.blob(),
    filename: extractFilename(response, `${groupId}_participantes.xlsx`)
  };
}

/**
 * Downloads a blank Excel template (.xlsx) for importing participants.
 */
export async function downloadExcelTemplate() {
  const response = await fetch(`${API_BASE_URL}/excel/template`);
  if (!response.ok) {
    throw new Error('Error al descargar la plantilla Excel');
  }
  return {
    blob: await response.blob(),
    filename: extractFilename(response, 'plantilla-santa-secreto.xlsx')
  };
}

/**
 * Imports participants and exclusions from an .xlsx file into an OPEN group (Admin action).
 */
export async function importGroupExcel(groupId, file, adminPasscode) {
  const formData = new FormData();
  formData.append('file', file);

  const headers = {};
  if (adminPasscode) {
    headers['X-Admin-Passcode'] = adminPasscode;
  }

  const response = await fetch(`${API_BASE_URL}/groups/${groupId}/import`, {
    method: 'POST',
    headers,
    body: formData
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || 'Error al importar el archivo Excel');
  }
  return await response.json();
}
