// Ohana Charging Play (OCP) v2.7 - Accurate Battery Sync Engine
// Specifically tuned for iPhone Screen-On Charging rates

const batteryPercentEl = document.getElementById('batteryPercent');
const chargingStatusEl = document.getElementById('chargingStatus');
const boltIconEl = document.getElementById('boltIcon');
const themeBtn = document.getElementById('themeBtn');
const btnMinus = document.getElementById('btnMinus');
const btnPlus = document.getElementById('btnPlus');
const rateLabel = document.getElementById('rateLabel');

let currentBattery = 75;
let isCharging = true;
let wakeLock = null;
let isHardwareApiActive = false;
let audioCtx = null;

// Realistic Screen-On Charging Profiles for iPhone (Screen on consumes ~1.5W):
// 5W slow charger: ~140-160s per 1%
// 10W-12W normal charger: ~110-125s per 1%
// 18W-20W PD fast charger: ~75-85s per 1%
const CHARGER_PROFILES = [
    { id: 'normal', name: 'সাধারণ চার্জার', rate: 120, icon: '🔌' },
    { id: 'slow', name: 'স্লো ৫W চার্জার', rate: 150, icon: '🐢' },
    { id: 'fast', name: '২০W ফাস্ট চার্জার', rate: 75, icon: '⚡' },
    { id: 'wireless', name: 'ওয়্যারলেস/ম্যাগসেফ', rate: 135, icon: '🧲' }
];

let currentProfileIndex = parseInt(localStorage.getItem('ocp_profile_index') || '0', 10);
if (isNaN(currentProfileIndex) || currentProfileIndex < 0 || currentProfileIndex >= CHARGER_PROFILES.length) {
    currentProfileIndex = 0;
}

let userCalibratedOffset = parseInt(localStorage.getItem('ocp_calibrated_offset') || '0', 10);
if (isNaN(userCalibratedOffset)) userCalibratedOffset = 0;

function getSecondsPerPercent(pct) {
    const base = CHARGER_PROFILES[currentProfileIndex].rate + userCalibratedOffset;
    let multiplier = 1.0;
    if (pct < 50) {
        multiplier = 0.92;
    } else if (pct >= 80 && pct < 90) {
        multiplier = 1.3; // Slower above 80% (Apple Optimized Battery)
    } else if (pct >= 90) {
        multiplier = 1.7; // Very slow trickle charging near 100%
    }
    return Math.max(45, Math.round(base * multiplier));
}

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
            const notes = [523.25, 659.25, 783.99, 1046.5];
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
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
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

// 4. Battery Display Updates
function updateDisplay(level, charging) {
    batteryPercentEl.textContent = Math.round(level);
    
    if (level >= 100) {
        chargingStatusEl.textContent = 'FULLY CHARGED (100%)';
        chargingStatusEl.style.borderColor = '#ffea00';
        chargingStatusEl.style.color = '#ffea00';
        if (rateLabel) rateLabel.textContent = '🎉 ফুল চার্জ (১০০%)';
    } else if (charging) {
        chargingStatusEl.textContent = 'CHARGING';
        chargingStatusEl.style.borderColor = 'var(--primary-color)';
        chargingStatusEl.style.color = 'var(--primary-color)';
        
        const profile = CHARGER_PROFILES[currentProfileIndex];
        const sec = getSecondsPerPercent(level);
        const mins = (sec / 60).toFixed(1);
        if (rateLabel) {
            rateLabel.innerHTML = `${profile.icon} ${profile.name} • <b>~${mins} মিনিট</b>/১%`;
            rateLabel.title = "চার্জার স্পিড পরিবর্তন করতে ট্যাপ করুন";
        }
    } else {
        chargingStatusEl.textContent = 'NOT CHARGING';
        chargingStatusEl.style.borderColor = '#ff4444';
        chargingStatusEl.style.color = '#ff4444';
        if (rateLabel) rateLabel.textContent = 'চার্জার সংযুক্ত নেই';
    }
}

function pulseBatteryAnimation() {
    batteryPercentEl.style.transform = 'scale(1.08)';
    batteryPercentEl.style.transition = 'transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)';
    setTimeout(() => {
        batteryPercentEl.style.transform = 'scale(1)';
    }, 280);
}

// Initial display
updateDisplay(currentBattery, isCharging);

// 5. Charging Engine (Paced accurately to real-world battery accumulation)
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

// 6. Hardware Battery API (Chromium / Android fallback)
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

// 7. Interactive Speed Switcher & Self-Learning
// Tap badge to switch charger wattage profile
if (rateLabel) {
    rateLabel.addEventListener('click', (e) => {
        e.stopPropagation();
        getAudioContext();
        currentProfileIndex = (currentProfileIndex + 1) % CHARGER_PROFILES.length;
        userCalibratedOffset = 0;
        localStorage.setItem('ocp_profile_index', currentProfileIndex);
        localStorage.setItem('ocp_calibrated_offset', '0');
        accumulatedSeconds = 0;
        updateDisplay(currentBattery, isCharging);
        pulseBatteryAnimation();
        playNotification('step');
    });
}

// If user clicks Minus: App was running faster than phone!
// -> Reduce battery by 1 AND slow down the charging rate by +15 seconds!
if (btnMinus) {
    btnMinus.addEventListener('click', (e) => {
        e.stopPropagation();
        getAudioContext();
        currentBattery = Math.max(1, currentBattery - 1);
        accumulatedSeconds = 0;
        userCalibratedOffset = Math.min(120, userCalibratedOffset + 15); // Make it slower
        localStorage.setItem('ocp_calibrated_offset', userCalibratedOffset);
        localStorage.setItem('ocp_last_battery', currentBattery);
        updateDisplay(currentBattery, isCharging);
        pulseBatteryAnimation();
    });
}

// If user clicks Plus: App was running slower than phone!
// -> Increase battery by 1 AND speed up the charging rate by -10 seconds!
if (btnPlus) {
    btnPlus.addEventListener('click', (e) => {
        e.stopPropagation();
        getAudioContext();
        currentBattery = Math.min(100, currentBattery + 1);
        accumulatedSeconds = 0;
        userCalibratedOffset = Math.max(-40, userCalibratedOffset - 10); // Make it faster
        localStorage.setItem('ocp_calibrated_offset', userCalibratedOffset);
        localStorage.setItem('ocp_last_battery', currentBattery);
        updateDisplay(currentBattery, isCharging);
        pulseBatteryAnimation();
        if (currentBattery === 100) playNotification('full');
    });
}

// Tap battery to directly set exact level
batteryPercentEl.addEventListener('click', (e) => {
    e.stopPropagation();
    getAudioContext();
    const val = prompt('আইফোনের বর্তমান আসল চার্জ পার্সেন্টেজ লিখুন (1-100):', currentBattery);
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

// Unlock audio context
window.addEventListener('touchstart', () => getAudioContext(), { once: true });
window.addEventListener('click', () => getAudioContext(), { once: true });

// 8. Screen Wake Lock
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
