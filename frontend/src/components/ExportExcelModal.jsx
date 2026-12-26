import React, { useState } from 'react';
import { exportGroupExcel, triggerFileDownload } from '../services/api';

/**
 * Modal component for downloading group participants and exclusions in Excel (.xlsx) format.
 */
export default function ExportExcelModal({
  isOpen,
  onClose,
  groupId,
  groupName,
  groupStatus,
  onExportSuccess
}) {
  const [adminPasscode, setAdminPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const isDrawn = groupStatus === 'CLOSED' || groupStatus === 'DRAW_PARTIAL';

  const handleClose = () => {
    setAdminPasscode('');
    setError('');
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { blob, filename } = await exportGroupExcel(groupId, adminPasscode);
      triggerFileDownload(blob, filename);
      setAdminPasscode('');
      onExportSuccess(filename);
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
            📥 Descargar Excel del Grupo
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
            background: isDrawn ? 'rgba(34, 197, 94, 0.12)' : 'rgba(56, 189, 248, 0.12)',
            border: `1px solid ${isDrawn ? 'rgba(34, 197, 94, 0.35)' : 'rgba(56, 189, 248, 0.35)'}`,
            borderRadius: '12px',
            padding: '14px 16px',
            marginBottom: '20px',
            fontSize: '0.9rem',
            color: '#e2e8f0',
            lineHeight: '1.5'
          }}
        >
          {isDrawn ? (
            <>
              El archivo <strong>.xlsx</strong> de <strong>{groupName}</strong> incluirá todos los participantes con sus correos reales, sus exclusiones anteriores <strong>y el amigo secreto asignado en este sorteo</strong>, listo para importarlo el próximo año sin repeticiones.
            </>
          ) : (
            <>
              Se descargará un archivo <strong>.xlsx</strong> con los participantes actuales de <strong>{groupName}</strong>, sus correos reales y sus exclusiones registradas.
            </>
          )}
        </div>

        {error && (
          <div style={{ background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #ef4444', color: '#fca5a5', padding: '12px', borderRadius: '8px', marginBottom: '16px', fontSize: '0.9rem' }}>
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Clave de Administrador (PIN)</label>
            <input
              type="password"
              className="form-input"
              placeholder="Ingresa la clave del organizador para descargar"
              value={adminPasscode}
              onChange={(e) => setAdminPasscode(e.target.value)}
              required
            />
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '24px' }}>
            <button type="button" className="btn-secondary" onClick={handleClose} disabled={loading}>
              Cancelar
            </button>
            <button type="submit" className="btn-gold" disabled={loading}>
              {loading ? 'Generando...' : '📥 Descargar .xlsx'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
