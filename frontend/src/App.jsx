import React, { useState } from 'react';
import Dashboard from './components/Dashboard';
import ChatInterface from './components/ChatInterface';
import Devices from './components/Devices';

const TABS = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'devices', label: 'Devices' },
    { id: 'chat', label: 'AI Assistant' },
];

function App() {
    const [activeTab, setActiveTab] = useState('dashboard');

    return (
        <div className="app-container">
            {/* ── Header ──────────────────────────────────────────────────── */}
            <header className="app-header">
                <div className="logo">
                    <div className="logo-icon">W</div>
                    <div>
                        <h1>Campus Wi-Fi Analytics</h1>
                        <div className="subtitle">Monitoring & Anomaly Detection</div>
                    </div>
                </div>

                <nav className="nav-tabs">
                    {TABS.map((tab) => (
                        <button
                            key={tab.id}
                            className={`nav-tab ${activeTab === tab.id ? 'active' : ''}`}
                            onClick={() => setActiveTab(tab.id)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </nav>

                <div className="status-badge online">
                    <span className="pulse"></span>
                    System Online
                </div>
            </header>

            {/* ── Main Content ────────────────────────────────────────────── */}
            <main className="main-content">
                {activeTab === 'dashboard' && <Dashboard />}
                {activeTab === 'devices' && <Devices />}
                {activeTab === 'chat' && <ChatInterface />}
            </main>
        </div>
    );
}

export default App;
