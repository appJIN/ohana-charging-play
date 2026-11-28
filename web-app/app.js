// Ohana Charging Play (OCP) v3.0 - Pure Minimal OLED Charging Display
// Zero debug text • Zero clutter • Smooth background accumulation

const batteryPercentEl = document.getElementById('batteryPercent');
const chargingStatusEl = document.getElementById('chargingStatus');
const boltIconEl = document.getElementById('boltIcon');
const themeBtn = document.getElementById('themeBtn');

let currentBattery = 75;
let isCharging = true;
let wakeLock = null;
let isHardwareApiActive = false;
let audioCtx = null;

// 1. Audio Synthesizer (Web Audio API)
function getAudioContext() {
    if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            audioCtx = new AudioContextClass();
        }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    return audioCtx;
}

function playNotification(tone = 'chime') {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;

        if (tone === 'full') {
            const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const startTime = ctx.currentTime + (idx * 0.15);
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, startTime);
                gain.gain.setValueAtTime(0.25, startTime);
                gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.5);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(startTime);
                osc.stop(startTime + 0.5);
            });
        } else if (tone === 'step') {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.06, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.1);
        }
    } catch (e) {}
}

// 2. Extract genuine battery percentage passed from iOS Shortcuts
function extractBatteryFromURL() {
    const fullUrl = window.location.href;
    const search = window.location.search || '';
    
    try {
        const urlParams = new URLSearchParams(search);
        const val = urlParams.get('battery') || urlParams.get('b') || urlParams.get('level') || urlParams.get('charge');
        if (val) return val;
    } catch(e) {}
    
    const match = fullUrl.match(/[?&#](?:battery|b|level|charge)?=?\s*(\d{1,3}(?:\.\d+)?)/i);
    if (match && match[1]) {
        return match[1];
    }
    return null;
}

const batteryFound = extractBatteryFromURL();
if (batteryFound !== null) {
    let parsed = parseFloat(batteryFound);
    if (parsed > 0 && parsed <= 1.0) {
        parsed = Math.round(parsed * 100);
    }
    if (!isNaN(parsed) && parsed > 0) {
        currentBattery = Math.min(100, Math.max(1, Math.round(parsed)));
    }
} else {
    const cached = localStorage.getItem('ocp_last_battery');
    currentBattery = cached ? parseInt(cached, 10) : 75;
}

localStorage.setItem('ocp_last_battery', currentBattery);

// 3. Themes
const themes = [
    { name: 'Neon Green', primary: '#00ff73', glow: 'rgba(0, 255, 115, 0.45)', secondary: '#008f3e' },
    { name: 'Cyber Cyan', primary: '#00e5ff', glow: 'rgba(0, 229, 255, 0.45)', secondary: '#00708f' },
    { name: 'Electric Violet', primary: '#bb00ff', glow: 'rgba(187, 0, 255, 0.45)', secondary: '#62008f' },
    { name: 'Solar Amber', primary: '#ffb300', glow: 'rgba(255, 179, 0, 0.45)', secondary: '#8f6400' }
];
let currentThemeIndex = 0;

function applyTheme(index) {
    const theme = themes[index];
    document.documentElement.style.setProperty('--primary-color', theme.primary);
    document.documentElement.style.setProperty('--primary-glow', theme.glow);
    document.documentElement.style.setProperty('--secondary-color', theme.secondary);
}

if (themeBtn) {
    themeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        getAudioContext();
        currentThemeIndex = (currentThemeIndex + 1) % themes.length;
        applyTheme(currentThemeIndex);
    });
}

// 4. Battery Display Updates (Clean Minimal OLED HUD)
function updateDisplay(level, charging) {
    batteryPercentEl.textContent = Math.round(level);
    
    if (level >= 100) {
        chargingStatusEl.textContent = 'FULLY CHARGED (100%)';
        chargingStatusEl.style.borderColor = '#ffea00';
        chargingStatusEl.style.color = '#ffea00';
    } else if (charging) {
        chargingStatusEl.textContent = 'CHARGING';
        chargingStatusEl.style.borderColor = 'var(--primary-color)';
        chargingStatusEl.style.color = 'var(--primary-color)';
    } else {
        chargingStatusEl.textContent = 'NOT CHARGING';
        chargingStatusEl.style.borderColor = '#ff4444';
        chargingStatusEl.style.color = '#ff4444';
    }
}

function pulseBatteryAnimation() {
    batteryPercentEl.style.transform = 'scale(1.08)';
    batteryPercentEl.style.transition = 'transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)';
    setTimeout(() => {
        batteryPercentEl.style.transform = 'scale(1)';
    }, 280);
}

// 5. Realistic Charging Speed (Calibrated for iPhone Screen-On Charging)
// Screen on consumes ~1.5W, so realistic charging takes ~120s per 1%
function getSecondsPerPercent(pct) {
    if (pct < 70) return 110;
    if (pct < 85) return 135;
    return 165; // Trickle charging near 100%
}

// Initial display
updateDisplay(currentBattery, isCharging);

// 6. Intelligent Real-Time Accumulation (Runs silently in background)
let lastCheckTime = Date.now();
let accumulatedSeconds = 0;

setInterval(() => {
    const now = Date.now();
    const deltaSeconds = (now - lastCheckTime) / 1000;
    lastCheckTime = now;

    if (isHardwareApiActive) return;
    if (!isCharging || currentBattery >= 100) return;

    if (deltaSeconds > 0 && deltaSeconds < 7200) {
        accumulatedSeconds += deltaSeconds;
    }

    let changed = false;
    while (accumulatedSeconds >= getSecondsPerPercent(currentBattery) && currentBattery < 100) {
        accumulatedSeconds -= getSecondsPerPercent(currentBattery);
        currentBattery += 1;
        changed = true;
    }

    if (changed) {
        localStorage.setItem('ocp_last_battery', currentBattery);
        updateDisplay(currentBattery, isCharging);
        pulseBatteryAnimation();
        
        if (currentBattery === 100) {
            playNotification('full');
        } else {
            playNotification('step');
        }
    }
}, 1000);

// 7. Hardware Battery API (where available: Android Chrome / PC)
if ('getBattery' in navigator) {
    navigator.getBattery().then(battery => {
        isHardwareApiActive = true;
        
        function syncHardwareBattery() {
            currentBattery = Math.round(battery.level * 100);
            isCharging = battery.charging;
            localStorage.setItem('ocp_last_battery', currentBattery);
            updateDisplay(currentBattery, isCharging);
            pulseBatteryAnimation();
        }
        
        syncHardwareBattery();
        battery.addEventListener('levelchange', syncHardwareBattery);
        battery.addEventListener('chargingchange', syncHardwareBattery);
    }).catch(() => {
        isHardwareApiActive = false;
    });
}

// 8. Discreet manual adjustment (Tap battery number if ever needed)
batteryPercentEl.addEventListener('click', (e) => {
    e.stopPropagation();
    getAudioContext();
    const val = prompt('ব্যাটারি পার্সেন্টেজ লিখুন (1-100):', currentBattery);
    if (val !== null) {
        const parsed = parseInt(val, 10);
        if (!isNaN(parsed) && parsed >= 1 && parsed <= 100) {
            currentBattery = parsed;
            accumulatedSeconds = 0;
            localStorage.setItem('ocp_last_battery', currentBattery);
            updateDisplay(currentBattery, isCharging);
            pulseBatteryAnimation();
            if (currentBattery === 100) playNotification('full');
        }
    }
});

// Unlock audio context on touch
window.addEventListener('touchstart', () => getAudioContext(), { once: true });
window.addEventListener('click', () => getAudioContext(), { once: true });

// 9. Screen Wake Lock API (Always-On screen while charging)
async function requestWakeLock() {
    try {
        if ('wakeLock' in navigator) {
            wakeLock = await navigator.wakeLock.request('screen');
        }
    } catch (err) {}
}

document.addEventListener('visibilitychange', async () => {
    if (wakeLock !== null && document.visibilityState === 'visible') {
        await requestWakeLock();
    }
});
window.addEventListener('touchstart', requestWakeLock, { once: true });
window.addEventListener('click', requestWakeLock, { once: true });
requestWakeLock();
