import React, { useState, useEffect, useCallback } from 'react';
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend,
    Filler,
} from 'chart.js';
import { Line, Doughnut } from 'react-chartjs-2';

ChartJS.register(
    CategoryScale, LinearScale, PointElement, LineElement,
    BarElement, ArcElement, Title, Tooltip, Legend, Filler
);

// ── API Configuration ───────────────────────────────────────────────────────

const API_BASE = 'http://localhost:3001/api';

// ── Chart Options (Dark Theme) ──────────────────────────────────────────────

const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 400 },
    plugins: {
        legend: { display: false },
        tooltip: {
            backgroundColor: 'rgba(10, 10, 10, 0.95)',
            titleColor: '#fff',
            bodyColor: '#b0b0b0',
            padding: 12,
            cornerRadius: 8,
            borderColor: 'rgba(255, 51, 51, 0.3)',
            borderWidth: 1,
            titleFont: { family: "'Inter', sans-serif", weight: '600' },
            bodyFont: { family: "'Inter', sans-serif" },
        },
    },
    scales: {
        x: {
            grid: { color: 'rgba(255, 255, 255, 0.06)' },
            ticks: { color: '#666', font: { family: "'Inter', sans-serif", size: 11 }, maxTicksLimit: 8 },
        },
        y: {
            grid: { color: 'rgba(255, 255, 255, 0.06)' },
            ticks: { color: '#666', font: { family: "'Inter', sans-serif", size: 11 } },
        },
    },
};

// ── Component ───────────────────────────────────────────────────────────────

function Dashboard() {
    const [metrics, setMetrics] = useState(null);
    const [history, setHistory] = useState([]);
    const [anomalies, setAnomalies] = useState([]);
    const [nearbyNetworks, setNearbyNetworks] = useState([]);
    const [timeRange, setTimeRange] = useState(60);
    const [error, setError] = useState(null);
    const [lastUpdate, setLastUpdate] = useState(null);
    const [stats, setStats] = useState({ dataPoints: 0, signalTrend: 0 });
    const [hasScanned, setHasScanned] = useState(false);

    // Fetch current metrics
    const fetchMetrics = useCallback(async () => {
        try {
            const res = await fetch(`${API_BASE}/metrics`);
            if (!res.ok) throw new Error(`Server error: ${res.status}`);
            const data = await res.json();
            setMetrics(data);
            setLastUpdate(new Date());
            setStats(data.stats || { dataPoints: 0, signalTrend: 0 });
            setError(null);
        } catch (err) {
            setError(`Cannot reach backend server. Make sure to run: cd backend && npm run dev`);
        }
    }, []);

    // Fetch history for charts
    const fetchHistory = useCallback(async () => {
        try {
            const res = await fetch(`${API_BASE}/history?minutes=${timeRange}`);
            const data = await res.json();
            setHistory(data.data || []);
        } catch (err) {
            console.error('History fetch error:', err);
        }
    }, [timeRange]);

    // Fetch anomalies
    const fetchAnomalies = useCallback(async () => {
        try {
            const res = await fetch(`${API_BASE}/anomalies?limit=10`);
            const data = await res.json();
            setAnomalies(data.anomalies || []);
        } catch (err) {
            console.error('Anomalies fetch error:', err);
        }
    }, []);

    // Scan nearby networks
    const scanNetworks = async () => {
        try {
            const res = await fetch(`${API_BASE}/network-scan`);
            const data = await res.json();
            setNearbyNetworks(data.networks || []);
            setHasScanned(true);
        } catch (err) {
            console.error('Network scan error:', err);
        }
    };

    // Auto-refresh every 10 seconds
    useEffect(() => {
        fetchMetrics();
        fetchHistory();
        fetchAnomalies();

        const interval = setInterval(() => {
            fetchMetrics();
            fetchHistory();
            fetchAnomalies();
        }, 10000);

        return () => clearInterval(interval);
    }, [fetchMetrics, fetchHistory, fetchAnomalies]);

    // Refetch history when time range changes
    useEffect(() => {
        fetchHistory();
    }, [timeRange, fetchHistory]);

    // ── Chart Data ──────────────────────────────────────────────────────────

    const formatTime = (ts) => {
        const d = new Date(ts);
        return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
    };

    const signalChartData = {
        labels: history.map(h => formatTime(h.timestamp)),
        datasets: [{
            label: 'Signal Strength (%)',
            data: history.map(h => h.signalPercent),
            borderColor: '#6366f1',
            backgroundColor: 'rgba(99, 102, 241, 0.1)',
            fill: true,
            tension: 0.3,
            pointRadius: history.length > 100 ? 0 : 2,
        }],
    };

    // Signal Quality Distribution calculation
    const getSignalDistribution = () => {
        if (history.length === 0) return { excellent: 0, good: 0, fair: 0, poor: 0 };
        let excellent = 0, good = 0, fair = 0, poor = 0;
        history.forEach(h => {
            const sig = h.signalPercent;
            if (sig >= 80) excellent++;
            else if (sig >= 60) good++;
            else if (sig >= 40) fair++;
            else poor++;
        });
        return { excellent, good, fair, poor };
    };

    const distribution = getSignalDistribution();
    const totalReadings = history.length || 1;

    const signalDistributionData = {
        labels: ['Excellent (80-100%)', 'Good (60-79%)', 'Fair (40-59%)', 'Poor (<40%)'],
        datasets: [{
            data: [distribution.excellent, distribution.good, distribution.fair, distribution.poor],
            backgroundColor: ['#10b981', '#6366f1', '#f59e0b', '#ef4444'],
            borderColor: 'rgba(10, 10, 10, 0.8)',
            borderWidth: 3,
            hoverOffset: 8,
        }],
    };

    const doughnutOptions = {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '65%',
        plugins: {
            legend: {
                position: 'top',
                labels: {
                    color: '#94a3b8',
                    padding: 16,
                    usePointStyle: true,
                    pointStyle: 'circle',
                    font: { size: 11 },
                },
            },
            tooltip: {
                backgroundColor: 'rgba(10, 10, 10, 0.95)',
                titleColor: '#fff',
                bodyColor: '#b0b0b0',
                padding: 12,
                cornerRadius: 8,
            },
        },
    };

    const speedChartData = {
        labels: history.map(h => formatTime(h.timestamp)),
        datasets: [
            {
                label: 'Receive (Mbps)',
                data: history.map(h => h.rxRate),
                borderColor: '#f59e0b',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                fill: true,
                tension: 0.3,
                pointRadius: history.length > 100 ? 0 : 2,
            },
            {
                label: 'Transmit (Mbps)',
                data: history.map(h => h.txRate),
                borderColor: '#10b981',
                backgroundColor: 'rgba(16, 185, 129, 0.08)',
                fill: true,
                tension: 0.3,
                pointRadius: history.length > 100 ? 0 : 2,
            },
        ],
    };

    // ── Helpers ─────────────────────────────────────────────────────────────

    const current = metrics?.current;

    // ── Error State ─────────────────────────────────────────────────────────

    if (error) {
        return (
            <div className="dashboard">
                <h1 className="dashboard-title">Wi-Fi Monitor</h1>
                <div className="building-card" style={{ textAlign: 'center', padding: '60px 40px' }}>
                    <div style={{ fontSize: '3rem', marginBottom: 20, color: '#ff3333' }}>!</div>
                    <h2 style={{ color: '#ff3333', marginBottom: 12 }}>Backend Server Not Running</h2>
                    <p style={{ color: '#94a3b8', marginBottom: 20 }}>{error}</p>
                    <div style={{ 
                        background: 'rgba(0,0,0,0.4)', 
                        borderRadius: 8, 
                        padding: 16, 
                        display: 'inline-block',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.9rem',
                        border: '1px solid rgba(255, 51, 51, 0.3)'
                    }}>
                        <div style={{ color: '#666', marginBottom: 4 }}># Open a terminal and run:</div>
                        <div style={{ color: '#10b981' }}>cd backend && npm run dev</div>
                    </div>
                </div>
            </div>
        );
    }

    // ── Loading State ───────────────────────────────────────────────────────

    if (!current) {
        return (
            <div className="dashboard">
                <h1 className="dashboard-title">Wi-Fi Monitor</h1>
                <p className="dashboard-subtitle">Connecting to network monitor...</p>
                <div className="stats-grid">
                    {[1, 2, 3, 4].map(i => (
                        <div className="stat-card indigo" key={i} style={{ opacity: 0.5 }}>
                            <div className="stat-header">
                                <span className="stat-label">Loading...</span>
                            </div>
                            <div className="stat-value">--</div>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    // ── Main Render ─────────────────────────────────────────────────────────

    const criticalCount = anomalies.filter(a => a.severity === 'CRITICAL').length;

    return (
        <div className="dashboard">
            {/* ── Title ───────────────────────────────────────────────────── */}
            <h1 className="dashboard-title">
                Wi-Fi Monitor — {current.ssid}
            </h1>
            <p className="dashboard-subtitle">
                Real-time monitoring of your Wi-Fi connection • Updated: {lastUpdate?.toLocaleTimeString()} • {stats.dataPoints} readings collected
            </p>

            {/* ── Stats Grid (4 cards) ────────────────────────────────────── */}
            <div className="stats-grid">
                {/* Signal Strength */}
                <div className={`stat-card ${current.connected ? 'indigo' : 'rose'}`}>
                    <div className="stat-header">
                        <span className="stat-label">Signal Strength</span>
                    </div>
                    <div className="stat-value">{current.signalPercent}%</div>
                    <div className={`stat-change ${stats.signalTrend >= 0 ? 'positive' : 'negative'}`}>
                        {stats.signalTrend >= 0 ? '↑' : '↓'} {Math.abs(stats.signalTrend)}% vs 5min avg
                    </div>
                </div>

                {/* Download Speed */}
                <div className="stat-card emerald">
                    <div className="stat-header">
                        <span className="stat-label">Download Speed</span>
                    </div>
                    <div className="stat-value">
                        {current.rxRate} <span style={{ fontSize: '0.5em', fontWeight: 400 }}>Mbps</span>
                    </div>
                    <div className="stat-change positive">Link rate capacity</div>
                </div>

                {/* Upload Speed */}
                <div className="stat-card amber">
                    <div className="stat-header">
                        <span className="stat-label">Upload Speed</span>
                    </div>
                    <div className="stat-value">
                        {current.txRate} <span style={{ fontSize: '0.5em', fontWeight: 400 }}>Mbps</span>
                    </div>
                    <div className="stat-change positive">Link rate capacity</div>
                </div>

                {/* Anomalies */}
                <div className="stat-card purple">
                    <div className="stat-header">
                        <span className="stat-label">Anomalies</span>
                    </div>
                    <div className="stat-value">{anomalies.length}</div>
                    <div className={`stat-change ${anomalies.length > 0 ? 'negative' : 'positive'}`}>
                        {anomalies.length > 0 ? `${criticalCount} critical` : '✓ No issues detected'}
                    </div>
                </div>
            </div>

            {/* ── Connection Details & Nearby Networks ────────────────────── */}
            <div className="metrics-grid">
                {/* Connection Details */}
                <div className="building-card">
                    <div className="building-header">
                        <div className="building-name">Connection Details</div>
                        <span 
                            className="building-id" 
                            style={{ 
                                background: current.connected ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                                color: current.connected ? '#10b981' : '#ef4444'
                            }}
                        >
                            {current.connected ? '● Connected' : '● Disconnected'}
                        </span>
                    </div>
                    <div className="metric-row">
                        <span className="metric-label">SSID</span>
                        <span className="metric-value">{current.ssid}</span>
                    </div>
                    <div className="metric-row">
                        <span className="metric-label">Band / Radio</span>
                        <span className="metric-value">{current.band} — {current.radioType}</span>
                    </div>
                    <div className="metric-row">
                        <span className="metric-label">Channel</span>
                        <span className="metric-value">{current.channel}</span>
                    </div>
                    <div className="metric-row">
                        <span className="metric-label">Authentication</span>
                        <span className="metric-value">{current.authentication}</span>
                    </div>
                    <div className="metric-row">
                        <span className="metric-label">BSSID</span>
                        <span className="metric-value">{current.bssid || 'Unknown'}</span>
                    </div>
                    <div className="load-bar">
                        <div 
                            className={`load-bar-fill ${
                                current.signalPercent >= 70 ? 'low' : 
                                current.signalPercent >= 40 ? 'moderate' : 'high'
                            }`}
                            style={{ width: `${current.signalPercent}%` }}
                        />
                    </div>
                </div>

                {/* Nearby Networks */}
                <div className="building-card">
                    <div className="building-header">
                        <div className="building-name">Nearby Networks</div>
                        <button 
                            className="nav-tab"
                            style={{ fontSize: '0.75rem', padding: '5px 12px' }}
                            onClick={scanNetworks}
                        >
                            Scan
                        </button>
                    </div>
                    {!hasScanned ? (
                        <div style={{ color: '#64748b', textAlign: 'center', padding: '40px 20px' }}>
                            Click "Scan" to discover nearby Wi-Fi networks
                        </div>
                    ) : nearbyNetworks.length === 0 ? (
                        <div style={{ color: '#64748b', textAlign: 'center', padding: '40px 20px' }}>
                            No other networks found
                        </div>
                    ) : (
                        nearbyNetworks.slice(0, 5).map((net, idx) => (
                            <div className="metric-row" key={idx}>
                                <span className="metric-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    {net.ssid || '(Hidden)'}
                                </span>
                                <span className="metric-value">{net.signal}%</span>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* ── Time Range Selector ─────────────────────────────────────── */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16, gap: 4 }}>
                {[
                    { label: '5m', value: 5 },
                    { label: '15m', value: 15 },
                    { label: '30m', value: 30 },
                    { label: '1h', value: 60 },
                    { label: '6h', value: 360 },
                    { label: '24h', value: 1440 },
                ].map(opt => (
                    <button
                        key={opt.value}
                        className={`nav-tab ${timeRange === opt.value ? 'active' : ''}`}
                        style={{ fontSize: '0.75rem', padding: '5px 12px' }}
                        onClick={() => setTimeRange(opt.value)}
                    >
                        {opt.label}
                    </button>
                ))}
            </div>

            {/* ── Charts ──────────────────────────────────────────────────── */}
            <div className="charts-grid">
                <div className="chart-card">
                    <h3>Signal Strength Over Time</h3>
                    <div className="chart-wrapper">
                        {history.length > 1 ? (
                            <Line 
                                data={signalChartData} 
                                options={{
                                    ...chartOptions,
                                    plugins: {
                                        ...chartOptions.plugins,
                                        legend: { 
                                            display: true, 
                                            position: 'top',
                                            labels: { color: '#94a3b8', boxWidth: 12, usePointStyle: true, pointStyle: 'circle' }
                                        }
                                    },
                                    scales: {
                                        ...chartOptions.scales,
                                        y: { 
                                            ...chartOptions.scales.y, 
                                            min: 0, 
                                            max: 100,
                                            ticks: { ...chartOptions.scales.y.ticks, callback: v => v + '%' }
                                        }
                                    }
                                }} 
                            />
                        ) : (
                            <div style={{ color: '#64748b', textAlign: 'center', paddingTop: 100 }}>
                                Collecting data... ({history.length} readings so far)
                            </div>
                        )}
                    </div>
                </div>

                <div className="chart-card">
                    <h3>Link Speed (Rx / Tx)</h3>
                    <div className="chart-wrapper">
                        {history.length > 1 ? (
                            <Line 
                                data={speedChartData} 
                                options={{
                                    ...chartOptions,
                                    plugins: {
                                        ...chartOptions.plugins,
                                        legend: { 
                                            display: true, 
                                            position: 'top',
                                            labels: { color: '#94a3b8', boxWidth: 12, usePointStyle: true, pointStyle: 'circle' }
                                        }
                                    },
                                    scales: {
                                        ...chartOptions.scales,
                                        y: { 
                                            ...chartOptions.scales.y, 
                                            min: 0,
                                            ticks: { ...chartOptions.scales.y.ticks, callback: v => v + ' Mbps' }
                                        }
                                    }
                                }} 
                            />
                        ) : (
                            <div style={{ color: '#64748b', textAlign: 'center', paddingTop: 100 }}>
                                Collecting data... ({history.length} readings so far)
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* ── Signal Quality + Anomalies Grid ───────────────────────── */}
            <div className="charts-grid">
                {/* Signal Quality Distribution */}
                <div className="chart-card">
                    <h3>Signal Quality Distribution</h3>
                    <div className="chart-wrapper" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                        {history.length > 1 ? (
                            <div style={{ width: '280px', height: '280px' }}>
                                <Doughnut data={signalDistributionData} options={doughnutOptions} />
                            </div>
                        ) : (
                            <div style={{ color: '#64748b', textAlign: 'center' }}>
                                Collecting data...
                            </div>
                        )}
                    </div>
                </div>

                {/* Detected Anomalies */}
                <div className="chart-card">
                    <h3>Detected Anomalies</h3>
                    <div style={{ maxHeight: '280px', overflowY: 'auto' }}>
                        {anomalies.length > 0 ? (
                            <div className="anomalies-list">
                                {anomalies.slice(0, 6).map((anomaly, idx) => (
                                    <div className="anomaly-item" key={idx}>
                                        <span className={`severity-badge ${anomaly.severity?.toLowerCase()}`}>
                                            {anomaly.severity}
                                        </span>
                                        <div style={{ flex: 1 }}>
                                            <div style={{ fontWeight: 600, marginBottom: 2 }}>
                                                {anomaly.type || 'NETWORK_ANOMALY'} — {new Date(anomaly.timestamp).toLocaleTimeString()}
                                            </div>
                                            <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                                                {anomaly.message || 'Anomaly detected'}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div style={{ color: '#64748b', textAlign: 'center', padding: '60px 20px' }}>
                                <div style={{ fontSize: '1.5rem', marginBottom: 12, color: '#10b981' }}>OK</div>
                                No anomalies detected
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Dashboard;
