/**
 * Campus Wi-Fi Analytics — Backend Server
 *
 * Reads REAL Wi-Fi data from Windows using `netsh wlan show interfaces`
 * and serves it to the React frontend via REST API.
 */

import express from 'express';
import cors from 'cors';
import { execSync } from 'child_process';

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// ── In-Memory Data Store ────────────────────────────────────────────────────

const metricsHistory = [];
const anomalies = [];
const MAX_HISTORY = 1440;
const deviceNicknames = {};
const blockedDevices = new Set();

// ── Device History & Alerts ─────────────────────────────────────────────────

const knownDevices = new Map(); // mac -> { firstSeen, lastSeen, ip, vendor, connectionHistory }
const deviceAlerts = []; // { timestamp, type, device, message }
const MAX_ALERTS = 100;
const MAX_CONNECTION_HISTORY = 50;

function trackDevice(device) {
    const mac = device.mac;
    const now = new Date().toISOString();
    
    if (!knownDevices.has(mac)) {
        // New device detected!
        const newDevice = {
            mac,
            ip: device.ip,
            vendor: device.vendor,
            nickname: device.nickname,
            firstSeen: now,
            lastSeen: now,
            isOnline: true,
            connectionHistory: [{ event: 'first_seen', timestamp: now, ip: device.ip }],
        };
        knownDevices.set(mac, newDevice);
        
        // Create alert for new device
        if (!device.isYou && !device.isGateway) {
            deviceAlerts.unshift({
                id: Date.now(),
                timestamp: now,
                type: 'NEW_DEVICE',
                severity: 'WARNING',
                mac,
                ip: device.ip,
                vendor: device.vendor,
                message: `New device joined: ${device.vendor || 'Unknown'} (${device.ip})`,
                acknowledged: false,
            });
            while (deviceAlerts.length > MAX_ALERTS) deviceAlerts.pop();
        }
    } else {
        // Update existing device
        const existing = knownDevices.get(mac);
        const wasOffline = !existing.isOnline;
        
        // Check if IP changed
        if (existing.ip !== device.ip) {
            existing.connectionHistory.unshift({
                event: 'ip_changed',
                timestamp: now,
                oldIp: existing.ip,
                newIp: device.ip,
            });
        }
        
        // Device came back online
        if (wasOffline) {
            existing.connectionHistory.unshift({
                event: 'reconnected',
                timestamp: now,
                ip: device.ip,
            });
            deviceAlerts.unshift({
                id: Date.now(),
                timestamp: now,
                type: 'DEVICE_RECONNECTED',
                severity: 'INFO',
                mac,
                ip: device.ip,
                vendor: device.vendor,
                message: `Device reconnected: ${existing.nickname || device.vendor || 'Unknown'} (${device.ip})`,
                acknowledged: false,
            });
            while (deviceAlerts.length > MAX_ALERTS) deviceAlerts.pop();
        }
        
        existing.ip = device.ip;
        existing.lastSeen = now;
        existing.isOnline = true;
        existing.vendor = device.vendor || existing.vendor;
        existing.nickname = device.nickname || existing.nickname;
        
        // Trim history
        while (existing.connectionHistory.length > MAX_CONNECTION_HISTORY) {
            existing.connectionHistory.pop();
        }
    }
}

function markOfflineDevices(currentMacs) {
    const now = new Date().toISOString();
    for (const [mac, device] of knownDevices) {
        if (!currentMacs.has(mac) && device.isOnline) {
            device.isOnline = false;
            device.connectionHistory.unshift({
                event: 'disconnected',
                timestamp: now,
            });
            if (!device.isGateway) {
                deviceAlerts.unshift({
                    id: Date.now(),
                    timestamp: now,
                    type: 'DEVICE_DISCONNECTED',
                    severity: 'INFO',
                    mac,
                    ip: device.ip,
                    vendor: device.vendor,
                    message: `Device disconnected: ${device.nickname || device.vendor || 'Unknown'} (${device.ip})`,
                    acknowledged: false,
                });
                while (deviceAlerts.length > MAX_ALERTS) deviceAlerts.pop();
            }
        }
    }
}

// ── MAC Vendor Lookup (API + cache + static fallback) ───────────────────────

const MAC_VENDORS = {
    '00:50:56': 'VMware', '00:0c:29': 'VMware', '00:1c:42': 'Parallels',
    '08:00:27': 'VirtualBox', '0a:00:27': 'VirtualBox',
    'b8:27:eb': 'Raspberry Pi', 'dc:a6:32': 'Raspberry Pi',
    'ac:84:c6': 'TP-Link', 'c0:06:c3': 'TP-Link', '50:c7:bf': 'TP-Link',
    '30:b5:c2': 'TP-Link', '14:eb:b6': 'TP-Link', 'b0:be:76': 'TP-Link',
    '44:d9:e7': 'Ubiquiti', '78:8a:20': 'Ubiquiti',
    '00:50:f2': 'Microsoft', '7c:1e:52': 'Microsoft',
    '3c:22:fb': 'Apple', 'a8:51:5b': 'Apple', '28:f0:76': 'Apple',
    'f0:18:98': 'Apple', '14:7d:da': 'Apple', '88:e9:fe': 'Apple',
    'ac:de:48': 'Apple', 'a4:83:e7': 'Apple',
    'b4:2e:99': 'Samsung', 'cc:07:ab': 'Samsung', '10:2c:6b': 'Samsung',
    'a8:93:4a': 'Samsung', '38:8b:59': 'Samsung', 'c4:73:1e': 'Samsung',
    '9c:5c:f9': 'Sony', '78:c8:81': 'Sony',
    'c8:69:cd': 'Xiaomi', '74:23:44': 'Xiaomi', '58:44:98': 'Xiaomi',
    '00:9e:c8': 'Xiaomi', '64:cc:2e': 'Xiaomi', 'b0:e2:35': 'Xiaomi',
    '7c:b2:7d': 'Intel', '00:1e:64': 'Intel', '68:05:ca': 'Intel',
    'e8:6f:38': 'Realtek', '00:e0:4c': 'Realtek',
    '00:1a:79': 'Dell', 'f8:bc:12': 'Dell', '18:03:73': 'Dell',
    'd0:bf:9c': 'HP', '00:21:5a': 'HP',
    '00:24:b2': 'Netgear', '28:c6:8e': 'Netgear',
    '2c:f0:5d': 'Realme', '38:d5:47': 'ASUS', '04:92:26': 'ASUS',
    'dc:f5:05': 'Huawei', '00:e0:fc': 'Huawei', '48:46:fb': 'Huawei',
    '70:8b:cd': 'ASUS', 'a8:5e:45': 'ASUS',
    // Indian ISP / common brands
    'b4:a7:c6': 'Jio (Reliance)', '04:95:e6': 'Jio (Reliance)',
    'a0:d8:07': 'Jio (Reliance)', '1c:b0:44': 'Reliance Jio',
    '5c:c3:07': 'OPPO', '98:f1:99': 'OPPO', 'a4:3b:fa': 'OPPO',
    'cc:46:d6': 'Vivo', '88:b1:11': 'Vivo', '78:44:76': 'Vivo',
    '94:65:2d': 'OnePlus', 'c0:ee:fb': 'OnePlus',
    '10:76:36': 'Realme', '50:8a:06': 'Realme',
    'a0:65:18': 'Redmi/Xiaomi', '5c:02:14': 'Redmi/Xiaomi',
    'd8:63:75': 'Motorola', '60:be:b5': 'Motorola',
    'b0:68:e6': 'Nokia', '48:a4:93': 'Nothing',
    '34:ce:00': 'Xiaomi', 'fc:64:ba': 'Xiaomi',
};

// Cache for API-resolved vendors
const vendorCache = {};

function lookupMacVendor(mac) {
    if (!mac) return 'Unknown';
    const prefix = mac.substring(0, 8).toLowerCase().replace(/-/g, ':');
    // Check static table first
    if (MAC_VENDORS[prefix]) return MAC_VENDORS[prefix];
    // Check cache
    if (vendorCache[prefix]) return vendorCache[prefix];
    return 'Unknown';
}

// Async function to resolve vendor from online API
async function resolveVendorOnline(mac) {
    const prefix = mac.substring(0, 8).toLowerCase().replace(/-/g, ':');
    if (MAC_VENDORS[prefix] || vendorCache[prefix]) return MAC_VENDORS[prefix] || vendorCache[prefix];
    try {
        const macFormatted = prefix.replace(/:/g, '');
        const res = await fetch(`https://api.macvendors.com/${macFormatted}`, {
            signal: AbortSignal.timeout(3000),
        });
        if (res.ok) {
            const vendor = (await res.text()).trim();
            if (vendor && !vendor.includes('Not Found')) {
                vendorCache[prefix] = vendor;
                return vendor;
            }
        }
    } catch (e) { /* API failed, use static */ }
    vendorCache[prefix] = 'Unknown';
    return 'Unknown';
}

// ── Wi-Fi Data Parser ───────────────────────────────────────────────────────

function parseWiFiInterfaces() {
    try {
        const output = execSync('netsh wlan show interfaces', { encoding: 'utf-8' });
        const lines = output.split('\n').map(l => l.trim());
        const data = {};
        for (const line of lines) {
            const colonIdx = line.indexOf(':');
            if (colonIdx === -1) continue;
            const key = line.substring(0, colonIdx).trim().toLowerCase();
            const value = line.substring(colonIdx + 1).trim();
            data[key] = value;
        }
        const signalPercent = parseInt((data['signal'] || '0%').replace('%', ''), 10) || 0;
        const rxRate = parseFloat(data['receive rate (mbps)'] || '0');
        const txRate = parseFloat(data['transmit rate (mbps)'] || '0');
        const channel = parseInt(data['channel'] || '0', 10);
        const band = data['band'] || data['radio type'] || 'Unknown';

        return {
            timestamp: new Date().toISOString(),
            connected: (data['state'] || '').toLowerCase().includes('connect'),
            ssid: data['ssid'] || data['profile'] || 'Unknown',
            bssid: data['bssid'] || 'Unknown',
            networkType: data['network type'] || 'Infrastructure',
            radioType: data['radio type'] || 'Unknown',
            band, channel, signalPercent, rxRate, txRate,
            authentication: data['authentication'] || 'Unknown',
            cipher: data['cipher'] || 'Unknown',
            profileName: data['profile'] || 'Unknown',
            interfaceName: data['name'] || 'Wi-Fi',
            description: data['description'] || '',
            physicalAddress: data['physical address'] || '',
        };
    } catch (err) {
        console.error('Error reading Wi-Fi data:', err.message);
        return {
            timestamp: new Date().toISOString(), connected: false,
            ssid: 'Error', signalPercent: 0, rxRate: 0, txRate: 0, channel: 0, band: 'Unknown',
        };
    }
}

function parseAvailableNetworks() {
    try {
        const output = execSync('netsh wlan show networks mode=bssid', { encoding: 'utf-8' });
        const lines = output.split('\n').map(l => l.trim());
        const networks = [];
        let current = {};
        for (const line of lines) {
            const colonIdx = line.indexOf(':');
            if (colonIdx === -1) continue;
            const key = line.substring(0, colonIdx).trim().toLowerCase();
            const value = line.substring(colonIdx + 1).trim();
            if (key.startsWith('ssid') && !key.includes('bssid')) {
                if (current.ssid) networks.push(current);
                current = { ssid: value };
            } else if (key.includes('bssid')) { current.bssid = value; }
            else if (key.includes('signal')) { current.signal = parseInt(value.replace('%', ''), 10) || 0; }
            else if (key.includes('channel')) { current.channel = parseInt(value, 10) || 0; }
            else if (key.includes('authentication')) { current.authentication = value; }
            else if (key.includes('radio') || key.includes('band')) { current.band = value; }
        }
        if (current.ssid) networks.push(current);
        return networks;
    } catch (err) { return []; }
}

// ── Anomaly Detection ───────────────────────────────────────────────────────

function detectAnomalies(metric) {
    if (metricsHistory.length < 5) return;
    const recent = metricsHistory.slice(-30);
    const avgSignal = recent.reduce((s, m) => s + m.signalPercent, 0) / recent.length;
    const signalDrop = avgSignal - metric.signalPercent;

    if (signalDrop > 30) {
        anomalies.push({
            timestamp: metric.timestamp, type: 'SIGNAL_DROP',
            severity: signalDrop > 50 ? 'CRITICAL' : 'SUSPICIOUS',
            message: `Signal dropped from ${Math.round(avgSignal)}% to ${metric.signalPercent}% (−${Math.round(signalDrop)}%)`,
        });
    }
    if (!metric.connected && recent[recent.length - 1]?.connected) {
        anomalies.push({
            timestamp: metric.timestamp, type: 'DISCONNECTION', severity: 'CRITICAL',
            message: `Wi-Fi disconnected from ${recent[recent.length - 1]?.ssid || 'network'}`,
        });
    }
    const avgRx = recent.reduce((s, m) => s + m.rxRate, 0) / recent.length;
    if (avgRx > 0 && metric.rxRate < avgRx * 0.3) {
        anomalies.push({
            timestamp: metric.timestamp, type: 'SPEED_DROP', severity: 'SUSPICIOUS',
            message: `Receive rate dropped to ${metric.rxRate} Mbps (avg: ${Math.round(avgRx)} Mbps)`,
        });
    }
    while (anomalies.length > 100) anomalies.shift();
}

// ── Network Device Discovery ────────────────────────────────────────────────

function getWiFiSubnet() {
    try {
        // Step 1: Get the Wi-Fi adapter name from netsh wlan
        const wlanOutput = execSync('netsh wlan show interfaces', { encoding: 'utf-8' });
        const nameMatch = wlanOutput.match(/Name\s*:\s*(.+)/i);
        const adapterName = nameMatch ? nameMatch[1].trim() : 'Wi-Fi';

        // Step 2: Get IP config for that specific adapter
        const ipOutput = execSync(`netsh interface ip show config name="${adapterName}"`, { encoding: 'utf-8' });
        const ipMatch = ipOutput.match(/IP Address:\s*([\d.]+)/i) || ipOutput.match(/(\d+\.\d+\.\d+\.\d+)\/\d+/);
        if (ipMatch) {
            const ip = ipMatch[1];
            const parts = ip.split('.');
            return { ip, subnet: `${parts[0]}.${parts[1]}.${parts[2]}`, adapterName };
        }

        // Fallback: parse ipconfig looking only for the adapter by name
        const ipconfigOutput = execSync('ipconfig', { encoding: 'utf-8' });
        const sections = ipconfigOutput.split(/\r?\n\r?\n/);
        for (const section of sections) {
            if (section.includes(adapterName) && !/vmware|virtualbox/i.test(section)) {
                const match = section.match(/IPv4 Address[.\s]*:\s*([\d.]+)/i);
                if (match) {
                    const ip = match[1];
                    const parts = ip.split('.');
                    return { ip, subnet: `${parts[0]}.${parts[1]}.${parts[2]}`, adapterName };
                }
            }
        }
    } catch (err) {
        console.error('Error detecting subnet:', err.message);
    }
    return null;
}

function pingSubnet(subnet) {
    // Run fast parallel ping sweep using a batch for-loop
    // This pings all 254 IPs concurrently and waits for them to finish
    try {
        console.log(`📡 Scanning subnet ${subnet}.0/24 ...`);
        // Use a batch for loop that starts pings in background with minimal timeout
        execSync(
            `cmd /c "for /L %i in (1,1,254) do @start /b ping -n 1 -w 300 ${subnet}.%i > nul 2>&1"`,
            { encoding: 'utf-8', timeout: 15000, windowsHide: true }
        );
        // Give pings a moment to complete and populate ARP cache
    } catch (err) {
        // Timeout is expected — pings run in background
    }
}

function discoverDevices(doPingSweep = false) {
    try {
        const subnetInfo = getWiFiSubnet();

        // If sweep requested, ping the entire subnet first to populate ARP cache
        if (doPingSweep && subnetInfo) {
            pingSubnet(subnetInfo.subnet);
            // Wait a bit for ARP cache to populate
            execSync('ping -n 1 -w 2000 127.0.0.1 > nul', { encoding: 'utf-8', windowsHide: true });
        }

        const output = execSync('arp -a', { encoding: 'utf-8' });
        const lines = output.split('\n');
        const devices = [];
        let currentInterface = '';

        for (const line of lines) {
            const trimmed = line.trim();
            const ifMatch = trimmed.match(/Interface:\s+([\d.]+)/);
            if (ifMatch) { currentInterface = ifMatch[1]; continue; }

            const entryMatch = trimmed.match(/^([\d.]+)\s+([\da-f]{2}[-:][\da-f]{2}[-:][\da-f]{2}[-:][\da-f]{2}[-:][\da-f]{2}[-:][\da-f]{2})\s+(\w+)/i);
            if (entryMatch) {
                const [, ip, mac, type] = entryMatch;
                if (mac === 'ff-ff-ff-ff-ff-ff' || ip.endsWith('.255')) continue;
                if (ip.startsWith('224.') || ip.startsWith('239.') || ip.startsWith('255.')) continue;

                const normalizedMac = mac.toLowerCase();
                const vendor = lookupMacVendor(normalizedMac);

                // Filter out VMware/VirtualBox virtual interfaces
                const isVirtual = /vmware|virtualbox|vbox/i.test(vendor) ||
                    currentInterface.startsWith('192.168.200.') ||
                    currentInterface.startsWith('192.168.241.') ||
                    currentInterface.startsWith('192.168.56.');

                devices.push({
                    ip, mac: normalizedMac, type,
                    vendor,
                    interface: currentInterface,
                    nickname: deviceNicknames[normalizedMac] || null,
                    isBlocked: blockedDevices.has(normalizedMac),
                    isGateway: ip.endsWith('.1'),
                    isVirtual,
                    isYou: subnetInfo ? ip === subnetInfo.ip : false,
                });
            }
        }
        // Add the user's own device (your IP doesn't show in ARP)
        if (subnetInfo) {
            const alreadyThere = devices.find(d => d.ip === subnetInfo.ip);
            if (!alreadyThere) {
                const wifiData = parseWiFiInterfaces();
                const myMac = (wifiData.physicalAddress || '').toLowerCase();
                devices.push({
                    ip: subnetInfo.ip, mac: myMac, type: 'self',
                    vendor: lookupMacVendor(myMac.replace(/-/g, ':')),
                    interface: subnetInfo.ip,
                    nickname: deviceNicknames[myMac] || wifiData.interfaceName || 'This PC',
                    isBlocked: false, isGateway: false, isVirtual: false,
                    isYou: true,
                });
            }
        }

        // Sort: gateway first, then you, then real, then virtual
        devices.sort((a, b) => {
            if (a.isGateway && !b.isGateway) return -1;
            if (!a.isGateway && b.isGateway) return 1;
            if (a.isYou && !b.isYou) return -1;
            if (!a.isYou && b.isYou) return 1;
            if (!a.isVirtual && b.isVirtual) return -1;
            if (a.isVirtual && !b.isVirtual) return 1;
            return 0;
        });

        // Track all discovered devices for history and alerts
        const currentMacs = new Set(devices.map(d => d.mac));
        devices.forEach(device => trackDevice(device));
        markOfflineDevices(currentMacs);

        return { devices, myIP: subnetInfo?.ip, subnet: subnetInfo?.subnet };
    } catch (err) {
        console.error('Error discovering devices:', err.message);
        return { devices: [], myIP: null, subnet: null };
    }
}

function resolveHostname(ip) {
    // Method 1: Try NetBIOS name lookup (best for Windows devices)
    try {
        const nbtOutput = execSync(`nbtstat -A ${ip}`, { encoding: 'utf-8', timeout: 3000, windowsHide: true });
        const nbtMatch = nbtOutput.match(/^\s*(\S+)\s+<00>\s+UNIQUE/m);
        if (nbtMatch && nbtMatch[1]) {
            return nbtMatch[1].trim();
        }
    } catch (e) { /* NetBIOS failed, try next method */ }

    // Method 2: Try DNS reverse lookup via ping -a
    try {
        const output = execSync(`ping -a -n 1 -w 500 ${ip}`, { encoding: 'utf-8', timeout: 3000, windowsHide: true });
        const match = output.match(/Pinging\s+(\S+)\s+\[/);
        if (match && match[1] !== ip) return match[1];
    } catch (e) { /* ignore */ }

    // Method 3: Try nslookup reverse DNS
    try {
        const nsOutput = execSync(`nslookup ${ip}`, { encoding: 'utf-8', timeout: 3000, windowsHide: true });
        const nsMatch = nsOutput.match(/Name:\s+(\S+)/);
        if (nsMatch && nsMatch[1] && !nsMatch[1].includes('in-addr.arpa')) {
            return nsMatch[1];
        }
    } catch (e) { /* ignore */ }

    return null;
}

function pingDevice(ip) {
    try {
        const output = execSync(`ping -n 3 -w 1000 ${ip}`, { encoding: 'utf-8', timeout: 10000 });
        const lossMatch = output.match(/(\d+)% loss/);
        const avgMatch = output.match(/Average = (\d+)ms/);
        const minMatch = output.match(/Minimum = (\d+)ms/);
        const maxMatch = output.match(/Maximum = (\d+)ms/);
        return {
            reachable: lossMatch ? parseInt(lossMatch[1]) < 100 : false,
            packetLoss: lossMatch ? parseInt(lossMatch[1]) : 100,
            avgLatency: avgMatch ? parseInt(avgMatch[1]) : null,
            minLatency: minMatch ? parseInt(minMatch[1]) : null,
            maxLatency: maxMatch ? parseInt(maxMatch[1]) : null,
        };
    } catch (err) {
        return { reachable: false, packetLoss: 100, avgLatency: null, error: err.message };
    }
}

// ── Data Collection Loop ────────────────────────────────────────────────────

function collectMetrics() {
    const metric = parseWiFiInterfaces();
    detectAnomalies(metric);
    metricsHistory.push(metric);
    while (metricsHistory.length > MAX_HISTORY) metricsHistory.shift();
    return metric;
}

console.log('📡 Starting Wi-Fi metrics collection (every 10s)...');
collectMetrics();
setInterval(collectMetrics, 10000);

// ── API Routes ──────────────────────────────────────────────────────────────

app.get('/api/status', (req, res) => {
    res.json(parseWiFiInterfaces());
});

app.get('/api/metrics', (req, res) => {
    const latest = metricsHistory[metricsHistory.length - 1] || parseWiFiInterfaces();
    const fiveMinAgo = metricsHistory.slice(-30);
    const avgSignal5m = fiveMinAgo.length > 0
        ? Math.round(fiveMinAgo.reduce((s, m) => s + m.signalPercent, 0) / fiveMinAgo.length)
        : latest.signalPercent;
    res.json({
        current: latest,
        signalTrend: latest.signalPercent - avgSignal5m,
        dataPoints: metricsHistory.length,
        collectionStarted: metricsHistory[0]?.timestamp,
        recentAnomalies: anomalies.slice(-5).reverse(),
    });
});

app.get('/api/history', (req, res) => {
    const minutes = parseInt(req.query.minutes || '60', 10);
    const limit = Math.min(minutes * 6, metricsHistory.length);
    const history = metricsHistory.slice(-limit);
    res.json({
        data: history, count: history.length,
        range: { from: history[0]?.timestamp, to: history[history.length - 1]?.timestamp },
    });
});

app.get('/api/anomalies', (req, res) => {
    const limit = parseInt(req.query.limit || '20', 10);
    res.json({ anomalies: anomalies.slice(-limit).reverse(), totalCount: anomalies.length });
});

app.get('/api/network-scan', (req, res) => {
    const networks = parseAvailableNetworks();
    res.json({ networks, count: networks.length, scannedAt: new Date().toISOString() });
});

app.get('/api/summary', (req, res) => {
    const current = metricsHistory[metricsHistory.length - 1] || parseWiFiInterfaces();
    const last30 = metricsHistory.slice(-30);
    const last360 = metricsHistory.slice(-360);
    const avgSignal = last30.length > 0 ? Math.round(last30.reduce((s, m) => s + m.signalPercent, 0) / last30.length) : 0;
    const avgRx = last30.length > 0 ? Math.round(last30.reduce((s, m) => s + m.rxRate, 0) / last30.length) : 0;
    const minSignal = last360.length > 0 ? Math.min(...last360.map(m => m.signalPercent)) : 0;
    const maxSignal = last360.length > 0 ? Math.max(...last360.map(m => m.signalPercent)) : 0;

    res.json({
        ssid: current.ssid, connected: current.connected,
        currentSignal: current.signalPercent, avgSignal5min: avgSignal, avgRxRate5min: avgRx,
        signalRange1h: { min: minSignal, max: maxSignal },
        channel: current.channel, band: current.band, radioType: current.radioType,
        rxRate: current.rxRate, txRate: current.txRate,
        recentAnomalies: anomalies.slice(-5).reverse(),
        totalDataPoints: metricsHistory.length, monitoringSince: metricsHistory[0]?.timestamp,
    });
});

// ── Device API Routes ───────────────────────────────────────────────────────

// Full scan: ping sweep entire subnet + hostname resolution
app.get('/api/devices', (req, res) => {
    const showVirtual = req.query.showVirtual === 'true';
    const result = discoverDevices(true); // true = do ping sweep
    let deviceList = showVirtual ? result.devices : result.devices.filter(d => !d.isVirtual);

    // Resolve hostnames for real devices (limit to 20 to avoid slowness)
    const withHostnames = deviceList.slice(0, 20).map(d => ({ ...d, hostname: resolveHostname(d.ip) }));
    res.json({
        devices: withHostnames, count: withHostnames.length,
        scannedAt: new Date().toISOString(),
        gateway: withHostnames.find(d => d.isGateway)?.ip || null,
        myIP: result.myIP, subnet: result.subnet,
    });
});

// Quick scan: ARP cache only, no ping sweep, no hostname resolution
app.get('/api/devices/quick', (req, res) => {
    const showVirtual = req.query.showVirtual === 'true';
    const result = discoverDevices(false); // false = no sweep
    const deviceList = showVirtual ? result.devices : result.devices.filter(d => !d.isVirtual);
    res.json({
        devices: deviceList, count: deviceList.length,
        scannedAt: new Date().toISOString(),
        myIP: result.myIP, subnet: result.subnet,
    });
});

app.get('/api/devices/ping/:ip', (req, res) => {
    const { ip } = req.params;
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) {
        return res.status(400).json({ error: 'Invalid IP address' });
    }
    res.json({ ip, ...pingDevice(ip), timestamp: new Date().toISOString() });
});

app.post('/api/devices/rename', (req, res) => {
    const { mac, nickname } = req.body;
    if (!mac) return res.status(400).json({ error: 'MAC address required' });
    const normalizedMac = mac.toLowerCase();
    if (nickname) { deviceNicknames[normalizedMac] = nickname; } else { delete deviceNicknames[normalizedMac]; }
    res.json({ success: true, mac: normalizedMac, nickname: nickname || null });
});

app.post('/api/devices/block', (req, res) => {
    const { ip, mac } = req.body;
    if (!ip || !mac) return res.status(400).json({ error: 'IP and MAC required' });
    try {
        const ruleName = `WiFiMonitor-Block-${mac.replace(/[:-]/g, '')}`;
        execSync(`netsh advfirewall firewall add rule name="${ruleName}" dir=in action=block remoteip=${ip}`, { encoding: 'utf-8' });
        execSync(`netsh advfirewall firewall add rule name="${ruleName}-out" dir=out action=block remoteip=${ip}`, { encoding: 'utf-8' });
        blockedDevices.add(mac.toLowerCase());
        res.json({ success: true, message: `Blocked ${ip} (${mac})`, blocked: true });
    } catch (err) {
        res.json({ success: false, message: 'Blocking requires running as Administrator', error: err.message });
    }
});

app.post('/api/devices/unblock', (req, res) => {
    const { ip, mac } = req.body;
    if (!ip || !mac) return res.status(400).json({ error: 'IP and MAC required' });
    try {
        const ruleName = `WiFiMonitor-Block-${mac.replace(/[:-]/g, '')}`;
        execSync(`netsh advfirewall firewall delete rule name="${ruleName}"`, { encoding: 'utf-8' });
        execSync(`netsh advfirewall firewall delete rule name="${ruleName}-out"`, { encoding: 'utf-8' });
        blockedDevices.delete(mac.toLowerCase());
        res.json({ success: true, message: `Unblocked ${ip} (${mac})`, blocked: false });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

// ── Device History & Alerts API ─────────────────────────────────────────────

// Get all device alerts (new devices, connections, disconnections)
app.get('/api/devices/alerts', (req, res) => {
    const limit = parseInt(req.query.limit || '50', 10);
    const unacknowledgedOnly = req.query.unacknowledged === 'true';
    
    let alerts = deviceAlerts;
    if (unacknowledgedOnly) {
        alerts = alerts.filter(a => !a.acknowledged);
    }
    
    res.json({
        alerts: alerts.slice(0, limit),
        totalCount: deviceAlerts.length,
        unacknowledgedCount: deviceAlerts.filter(a => !a.acknowledged).length,
    });
});

// Acknowledge an alert
app.post('/api/devices/alerts/acknowledge', (req, res) => {
    const { id, all } = req.body;
    
    if (all) {
        deviceAlerts.forEach(a => a.acknowledged = true);
        res.json({ success: true, message: 'All alerts acknowledged' });
    } else if (id) {
        const alert = deviceAlerts.find(a => a.id === id);
        if (alert) {
            alert.acknowledged = true;
            res.json({ success: true, message: 'Alert acknowledged' });
        } else {
            res.status(404).json({ error: 'Alert not found' });
        }
    } else {
        res.status(400).json({ error: 'Provide id or all=true' });
    }
});

// Get connection history for a specific device
app.get('/api/devices/history/:mac', (req, res) => {
    const mac = req.params.mac.toLowerCase();
    const device = knownDevices.get(mac);
    
    if (!device) {
        return res.status(404).json({ error: 'Device not found in history' });
    }
    
    res.json({
        mac,
        vendor: device.vendor,
        nickname: device.nickname,
        currentIp: device.ip,
        isOnline: device.isOnline,
        firstSeen: device.firstSeen,
        lastSeen: device.lastSeen,
        connectionHistory: device.connectionHistory,
    });
});

// Get all known devices (even offline ones)
app.get('/api/devices/known', (req, res) => {
    const includeOffline = req.query.includeOffline !== 'false';
    let devices = Array.from(knownDevices.values());
    
    if (!includeOffline) {
        devices = devices.filter(d => d.isOnline);
    }
    
    // Sort by lastSeen (most recent first)
    devices.sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen));
    
    res.json({
        devices,
        totalKnown: knownDevices.size,
        onlineCount: devices.filter(d => d.isOnline).length,
        offlineCount: devices.filter(d => !d.isOnline).length,
    });
});

// ── Start Server ────────────────────────────────────────────────────────────

app.listen(PORT, () => {
    console.log(`\n🌐 Wi-Fi Analytics API running at http://localhost:${PORT}`);
    console.log(`   GET  /api/status             → Real-time Wi-Fi status`);
    console.log(`   GET  /api/metrics            → Latest metrics + trend`);
    console.log(`   GET  /api/history            → Historical data`);
    console.log(`   GET  /api/anomalies          → Detected anomalies`);
    console.log(`   GET  /api/network-scan       → Available Wi-Fi networks`);
    console.log(`   GET  /api/summary            → Summary for chatbot`);
    console.log(`   GET  /api/devices            → Discover network devices`);
    console.log(`   GET  /api/devices/quick      → Quick device scan`);
    console.log(`   GET  /api/devices/ping/:ip   → Ping a device`);
    console.log(`   GET  /api/devices/alerts     → Device alerts`);
    console.log(`   GET  /api/devices/history/:mac → Device connection history`);
    console.log(`   GET  /api/devices/known      → All known devices`);
    console.log(`   POST /api/devices/rename     → Rename a device`);
    console.log(`   POST /api/devices/block      → Block a device`);
    console.log(`   POST /api/devices/unblock    → Unblock a device`);
    console.log(`   POST /api/devices/alerts/acknowledge → Acknowledge alerts\n`);
});
