import React, { useState, useCallback, useEffect } from 'react';

const API_BASE = 'http://localhost:3001/api';

function Devices() {
    const [devices, setDevices] = useState([]);
    const [scanning, setScanning] = useState(false);
    const [scanTime, setScanTime] = useState(null);
    const [gateway, setGateway] = useState(null);
    const [error, setError] = useState(null);
    const [toast, setToast] = useState(null);
    const [historyModal, setHistoryModal] = useState(null);
    const [renameModal, setRenameModal] = useState(null);
    const [newNickname, setNewNickname] = useState('');

    // Show toast message
    const showToast = (message, isError = false) => {
        setToast({ message, isError });
        setTimeout(() => setToast(null), 3000);
    };

    // Scan for devices
    const scanDevices = useCallback(async (full = true) => {
        setScanning(true);
        setError(null);
        try {
            const endpoint = full ? '/devices' : '/devices/quick';
            const res = await fetch(`${API_BASE}${endpoint}`);
            if (!res.ok) throw new Error(`Server error: ${res.status}`);
            const data = await res.json();
            setDevices(data.devices || []);
            setGateway(data.gateway);
            setScanTime(new Date().toLocaleTimeString());
        } catch (err) {
            setError(`Cannot reach backend. Run: cd backend && npm run dev`);
        } finally {
            setScanning(false);
        }
    }, []);

    // Auto-scan on mount
    useEffect(() => {
        scanDevices(false);
    }, [scanDevices]);

    // Get device icon based on vendor/type
    const getDeviceIcon = (device) => {
        const v = (device.vendor || '').toLowerCase();
        if (device.isGateway) return 'GW';
        if (device.isYou) return 'ME';
        if (v.includes('apple')) return 'AP';
        if (v.includes('samsung') || v.includes('xiaomi') || v.includes('huawei') || v.includes('realme')) return 'PH';
        if (v.includes('intel') || v.includes('realtek') || v.includes('dell')) return 'PC';
        if (v.includes('jio') || v.includes('reliance')) return 'RT';
        if (v.includes('tp-link') || v.includes('netgear')) return 'AP';
        return 'DV';
    };

    // Get device badge
    const getDeviceBadge = (device) => {
        if (device.isGateway) return { text: 'Gateway', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' };
        if (device.isYou) return { text: 'You', color: '#6366f1', bg: 'rgba(99, 102, 241, 0.15)' };
        return { text: 'dynamic', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.15)' };
    };

    // Get friendly device name
    const getDeviceName = (device) => {
        if (device.nickname) return device.nickname;
        if (device.hostname && device.hostname !== 'Unknown') return device.hostname;
        if (device.isGateway) return 'WIFI';
        if (device.isYou) return 'Wi-Fi';
        return device.ip;
    };

    // Ping device
    const pingDevice = async (ip) => {
        showToast(`Pinging ${ip}...`);
        try {
            const res = await fetch(`${API_BASE}/devices/ping/${ip}`);
            const data = await res.json();
            if (data.alive) {
                showToast(`✓ ${ip} is reachable (${data.time}ms)`);
            } else {
                showToast(`✗ ${ip} not reachable`, true);
            }
        } catch (err) {
            showToast(`Ping failed: ${err.message}`, true);
        }
    };

    // Rename device
    const openRenameModal = (device) => {
        setRenameModal(device);
        setNewNickname(device.nickname || '');
    };

    const submitRename = async () => {
        if (!renameModal) return;
        try {
            const res = await fetch(`${API_BASE}/devices/rename`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mac: renameModal.mac, nickname: newNickname })
            });
            const data = await res.json();
            if (data.success) {
                showToast(`✓ Device renamed to "${newNickname}"`);
                // Update local state
                setDevices(prev => prev.map(d => 
                    d.mac === renameModal.mac ? { ...d, nickname: newNickname } : d
                ));
            } else {
                showToast(`Rename failed: ${data.error}`, true);
            }
        } catch (err) {
            showToast(`Rename failed: ${err.message}`, true);
        }
        setRenameModal(null);
        setNewNickname('');
    };

    // View device history
    const viewHistory = async (device) => {
        showToast(`Loading history for ${device.mac}...`);
        try {
            const res = await fetch(`${API_BASE}/devices/history/${encodeURIComponent(device.mac)}`);
            const data = await res.json();
            setHistoryModal({ device, history: data.history || [] });
        } catch (err) {
            showToast(`Failed to load history: ${err.message}`, true);
        }
    };

    // Block device
    const blockDevice = async (device) => {
        if (!confirm(`Block device ${device.ip} (${device.mac})?\nThis will prevent it from accessing the network.`)) {
            return;
        }
        try {
            const res = await fetch(`${API_BASE}/devices/block`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mac: device.mac, ip: device.ip })
            });
            const data = await res.json();
            if (data.success) {
                showToast(`✓ Device ${device.ip} blocked`);
                // Update local state
                setDevices(prev => prev.map(d => 
                    d.mac === device.mac ? { ...d, blocked: true } : d
                ));
            } else {
                showToast(`Block failed: ${data.error}`, true);
            }
        } catch (err) {
            showToast(`Block failed: ${err.message}`, true);
        }
    };

    return (
        <div className="dashboard">
            {/* Toast notification */}
            {toast && (
                <div className={`toast ${toast.isError ? 'error' : 'success'}`}>
                    {toast.message}
                </div>
            )}

            {/* Header */}
            <h1 className="dashboard-title">Network Devices</h1>
            <p className="dashboard-subtitle">
                Discover, monitor, and manage devices connected to your network
                {scanTime && ` • Last scan: ${scanTime}`}
            </p>

            {/* Toolbar */}
            <div className="devices-toolbar" style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 28 }}>
                <button
                    className="btn btn-primary"
                    onClick={() => scanDevices(true)}
                    disabled={scanning}
                >
                    {scanning ? 'Scanning...' : 'Full Scan'}
                </button>
                <button
                    className="btn btn-secondary"
                    onClick={() => scanDevices(false)}
                    disabled={scanning}
                >
                    Quick Scan
                </button>
                {devices.length > 0 && (
                    <span style={{ marginLeft: 'auto', color: '#94a3b8', fontSize: '0.875rem' }}>
                        {devices.length} device{devices.length !== 1 ? 's' : ''} found
                    </span>
                )}
            </div>

            {/* Error State */}
            {error && (
                <div className="building-card" style={{ textAlign: 'center', padding: '60px 40px' }}>
                    <div style={{ fontSize: '2rem', marginBottom: 20, color: '#ff3333' }}>!</div>
                    <h2 style={{ color: '#ff3333', marginBottom: 12 }}>Connection Error</h2>
                    <p style={{ color: '#94a3b8' }}>{error}</p>
                </div>
            )}

            {/* Empty State */}
            {!scanning && devices.length === 0 && !error && (
                <div className="building-card" style={{ textAlign: 'center', padding: '80px 40px' }}>
                    <div style={{ fontSize: '2rem', marginBottom: 20, opacity: 0.4, fontWeight: 600 }}>---</div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: 8 }}>No Devices Found</div>
                    <div style={{ color: '#64748b' }}>
                        Click "Full Scan (with hostnames)" to discover devices connected to your network
                    </div>
                </div>
            )}

            {/* Loading State */}
            {scanning && devices.length === 0 && (
                <div className="building-card" style={{ textAlign: 'center', padding: '80px 40px' }}>
                    <div style={{ fontSize: '1.5rem', marginBottom: 20, fontWeight: 600 }}>...</div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: 8 }}>Scanning Network...</div>
                    <div style={{ color: '#64748b' }}>
                        This may take a few seconds
                    </div>
                </div>
            )}

            {/* Device Cards Grid */}
            {devices.length > 0 && (
                <div className="device-cards-grid">
                    {devices.map((device, idx) => {
                        const badge = getDeviceBadge(device);
                        return (
                            <div className="device-card" key={idx}>
                                {/* Card Header */}
                                <div className="device-card-header">
                                    <div className="device-card-icon">
                                        {getDeviceIcon(device)}
                                    </div>
                                    <div className="device-card-title">
                                        <div className="device-card-name">{getDeviceName(device)}</div>
                                        <div className="device-card-ip">{device.ip}</div>
                                    </div>
                                    <span 
                                        className="device-badge"
                                        style={{ background: badge.bg, color: badge.color }}
                                    >
                                        {badge.text}
                                    </span>
                                </div>

                                {/* Card Details */}
                                <div className="device-card-details">
                                    <div className="device-detail-row">
                                        <span className="device-detail-label">MAC Address</span>
                                        <span className="device-detail-value">{device.mac}</span>
                                    </div>
                                    <div className="device-detail-row">
                                        <span className="device-detail-label">Manufacturer</span>
                                        <span className="device-detail-value">{device.vendor || 'Unknown'}</span>
                                    </div>
                                    <div className="device-detail-row">
                                        <span className="device-detail-label">Via Interface</span>
                                        <span className="device-detail-value">{gateway || device.ip}</span>
                                    </div>
                                </div>

                                {/* Card Actions */}
                                <div className="device-card-actions">
                                    <button 
                                        className="device-action-btn"
                                        onClick={() => pingDevice(device.ip)}
                                    >
                                        Ping
                                    </button>
                                    <button 
                                        className="device-action-btn"
                                        onClick={() => openRenameModal(device)}
                                    >
                                        Rename
                                    </button>
                                    <button 
                                        className="device-action-btn"
                                        onClick={() => viewHistory(device)}
                                    >
                                        History
                                    </button>
                                    {!device.isGateway && !device.isYou && (
                                        <button 
                                            className="device-action-btn danger"
                                            onClick={() => blockDevice(device)}
                                        >
                                            Block
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Rename Modal */}
            {renameModal && (
                <div className="modal-overlay" onClick={() => setRenameModal(null)}>
                    <div className="modal-content" onClick={e => e.stopPropagation()}>
                        <h3>Rename Device</h3>
                        <p style={{ color: '#94a3b8', marginBottom: 16 }}>
                            {renameModal.ip} ({renameModal.mac})
                        </p>
                        <input
                            type="text"
                            className="modal-input"
                            placeholder="Enter nickname..."
                            value={newNickname}
                            onChange={(e) => setNewNickname(e.target.value)}
                            autoFocus
                        />
                        <div className="modal-actions">
                            <button className="btn btn-secondary" onClick={() => setRenameModal(null)}>
                                Cancel
                            </button>
                            <button className="btn btn-primary" onClick={submitRename}>
                                Save
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* History Modal */}
            {historyModal && (
                <div className="modal-overlay" onClick={() => setHistoryModal(null)}>
                    <div className="modal-content modal-wide" onClick={e => e.stopPropagation()}>
                        <h3>Device History</h3>
                        <p style={{ color: '#94a3b8', marginBottom: 16 }}>
                            {historyModal.device.ip} ({historyModal.device.mac})
                        </p>
                        {historyModal.history.length === 0 ? (
                            <p style={{ color: '#64748b', textAlign: 'center', padding: '20px 0' }}>
                                No history available for this device
                            </p>
                        ) : (
                            <div className="history-list">
                                {historyModal.history.map((entry, idx) => (
                                    <div key={idx} className="history-entry">
                                        <span className="history-time">{entry.timestamp}</span>
                                        <span className="history-event">{entry.event}</span>
                                        <span className="history-ip">{entry.ip}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                        <div className="modal-actions">
                            <button className="btn btn-secondary" onClick={() => setHistoryModal(null)}>
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default Devices;
