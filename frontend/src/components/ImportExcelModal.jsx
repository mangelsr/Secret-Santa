import React, { useState } from 'react';
import { downloadExcelTemplate, importGroupExcel, triggerFileDownload } from '../services/api';

/**
 * Modal component for bulk importing participants and exclusions from an Excel (.xlsx) file.
 */
export default function ImportExcelModal({
  isOpen,
  onClose,
  groupId,
  onImportSuccess
}) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleClose = () => {
    setSelectedFile(null);
    setAdminPasscode('');
    setError('');
    onClose();
  };

  const handleDownloadTemplate = async () => {
    setError('');
    setTemplateLoading(true);
    try {
      const { blob, filename } = await downloadExcelTemplate();
      triggerFileDownload(blob, filename);
    } catch (err) {
      setError(err.message);
    } finally {
      setTemplateLoading(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Selecciona un archivo Excel (.xlsx) para importar.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await importGroupExcel(groupId, selectedFile, adminPasscode);
      setSelectedFile(null);
      setAdminPasscode('');
      onImportSuccess(result);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={handleClose}>
      <div
        className="modal-content glass-card glow-gold"
        style={{ padding: '32px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h2 style={{ fontSize: '1.4rem', fontWeight: '700' }}>
            📤 Cargar Participantes desde Excel
          </h2>
          <button
            onClick={handleClose}
            style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.5rem', cursor: 'pointer' }}
          >
            ×
          </button>
        </div>

        <div
          style={{
            background: 'rgba(15, 23, 42, 0.55)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '12px',
            padding: '14px 16px',
            marginBottom: '18px',
            fontSize: '0.88rem',
            color: '#cbd5e1',
            lineHeight: '1.5'
          }}
        >
          <p style={{ marginBottom: '10px' }}>
            Sube un archivo <strong>.xlsx</strong> (por ejemplo, el descargado del año anterior) con las columnas <code>Nombre</code>, <code>Email</code> y <code>Exclusiones</code> (nombres o correos separados por coma). Si un correo ya existe en el grupo, se actualizarán sus datos y exclusiones.
          </p>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: '7px 14px', fontSize: '0.82rem' }}
            onClick={handleDownloadTemplate}
            disabled={templateLoading}
          >
            {templateLoading ? 'Descargando...' : '📄 Descargar plantilla de ejemplo (.xlsx)'}
          </button>
        </div>

        {error && (
          <div style={{ background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #ef4444', color: '#fca5a5', padding: '12px', borderRadius: '8px', marginBottom: '16px', fontSize: '0.9rem' }}>
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="excel-upload-input">
              Archivo Excel (.xlsx)
            </label>
            <div className="file-upload-box">
              <input
                id="excel-upload-input"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFileChange}
                style={{ width: '100%', color: '#e2e8f0', cursor: 'pointer' }}
              />
              {selectedFile && (
                <p style={{ marginTop: '8px', fontSize: '0.84rem', color: '#4ade80', fontWeight: '600' }}>
                  📎 {selectedFile.name}
                </p>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Clave de Administrador (PIN)</label>
            <input
              type="password"
              className="form-input"
              placeholder="Ingresa la clave del organizador"
              value={adminPasscode}
              onChange={(e) => setAdminPasscode(e.target.value)}
              required
            />
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '24px' }}>
            <button type="button" className="btn-secondary" onClick={handleClose} disabled={loading}>
              Cancelar
            </button>
            <button type="submit" className="btn-festive" disabled={loading}>
              {loading ? 'Importando...' : '📤 Importar Participantes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
