import React, { useEffect, useState } from 'react';

/**
 * Shows a recoverable warning when Electron respawns / loses the Java backend.
 */
const BackendStatusBanner = () => {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!(window.electron && window.electron.ipcRenderer)) {
      return undefined;
    }

    const handleBackendStatus = (payload) => {
      if (!payload || payload.status === 'up') {
        setStatus(null);
        return;
      }
      setStatus(payload);
    };

    window.electron.ipcRenderer.on('backend-status', handleBackendStatus);
    return () => {
      window.electron.ipcRenderer.removeListener('backend-status', handleBackendStatus);
    };
  }, []);

  if (!status) {
    return null;
  }

  const isDown = status.status === 'down';

  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 10000,
        padding: '10px 16px',
        textAlign: 'center',
        fontWeight: 600,
        color: '#ffffff',
        backgroundColor: isDown ? '#8b1e1e' : '#7a5b00',
        borderBottom: '1px solid #ffffff'
      }}
    >
      {status.message || (isDown ? 'Backend is down' : 'Backend reconnecting…')}
    </div>
  );
};

export default BackendStatusBanner;
