
import { supabase } from "/js/supabase.js";

// Keep this order aligned with the reward ranges in public.do_coin_spin().
const SLICES = [
  { label: '+25 Points', type: 'points', amount: 25, color: '#1a1f35', text: '#7eb8f7' },
  { label: '+1 Spin', type: 'spins', amount: 1, color: '#2a1a10', text: '#ffb830' },
  { label: '+50 Points', type: 'points', amount: 50, color: '#0f2a1a', text: '#22d07a' },
  { label: '+1 Ruby', type: 'ruby', amount: 1, color: '#1a1220', text: '#cc88ff' },
  { label: '+100 Points', type: 'points', amount: 100, color: '#1a1025', text: '#ff88cc' },
  { label: '+2 Spins', type: 'spins', amount: 2, color: '#0d1f2d', text: '#55ccff' },
  { label: '+250 Points', type: 'points', amount: 250, color: '#2a1508', text: '#ff9955' },
  { label: '0 Points', type: 'points', amount: 0, color: '#1a1f35', text: '#7eb8f7' }
];

const NUM_SLICES = SLICES.length;
const SLICE_ARC = (2 * Math.PI) / NUM_SLICES;

let currentAngle = 0;
let spinning = false;
let currentUser = null;

let balances = {
  points: 0,
  rubies: 0,
  weekly: 0,
  bonus: 0
};

let loading = false;

const canvas = document.getElementById('wheelCanvas');
const ctx = canvas.getContext('2d');

const spinsBtn = document.getElementById('spinWithSpinsBtn');
const pointsBtn = document.getElementById('spinWithPointsBtn');

const spinsLoader = document.getElementById('spinsLoader');
const pointsLoader = document.getElementById('pointsLoader');

const costNote = document.getElementById('spinCostNote');

const historySection = document.getElementById('historySection');
const historyToggle = document.getElementById('historyToggle');

const rewardOverlay = document.getElementById('rewardOverlay');

const popup = document.getElementById('spinPopup');
const popupIcon = document.getElementById('popupIcon');
const popupTitle = document.getElementById('popupTitle');
const popupMsg = document.getElementById('popupMsg');
const popupClose = document.getElementById('popupClose');


// ==========================================
// GENERAL POPUP
// ==========================================

function showPopup(type, customMessage = '') {

  const messages = {
    login: [
      '🔒',
      'Login required',
      'Log in to your Luso account to use the Coin Spinner.',
      'Login'
    ],

    nospins: [
      '🎯',
      'No spins available',
      'You do not have an available spin. You can use the Points button to spin for 50 Points.',
      'Got it'
    ],

    error: [
      '⚠️',
      'Spin unsuccessful',
      customMessage || 'The spin could not be processed. Please refresh and try again.',
      'Close'
    ]
  };

  const [icon, title, message, button] =
    messages[type] || messages.error;

  popupIcon.textContent = icon;
  popupTitle.textContent = title;
  popupMsg.textContent = message;
  popupClose.textContent = button;

  popupClose.onclick = () => {

    hidePopup();

    if (type === 'login') {
      document
        .querySelector('.auth-login-btn, .login-btn, [data-auth="login"]')
        ?.click();
    }
  };

  popup.classList.add('show');
}

function hidePopup() {
  popup.classList.remove('show');
}

popup.addEventListener('click', (event) => {
  if (event.target === popup) hidePopup();
});


// ==========================================
// WHEEL DRAWING
// ==========================================

function drawWheel(angle) {

  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const radius = cx - 4;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < NUM_SLICES; i++) {

    const start = angle + i * SLICE_ARC;
    const end = start + SLICE_ARC;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, end);
    ctx.closePath();

    ctx.fillStyle = SLICES[i].color;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();

    ctx.translate(cx, cy);
    ctx.rotate(start + SLICE_ARC / 2);

    ctx.textAlign = 'right';
    ctx.fillStyle = SLICES[i].text;
    ctx.font = '700 12px Syne, sans-serif';

    ctx.fillText(SLICES[i].label, radius - 12, 4);

    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, 2 * Math.PI);

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();
}


// ==========================================
// WHEEL ANIMATION
// ==========================================

function animateToSlice(targetIndex) {

  return new Promise((resolve) => {

    const extraFullSpins = 5 + Math.floor(Math.random() * 4);

    const sliceCenter =
      targetIndex * SLICE_ARC + SLICE_ARC / 2;

    const baseTarget = -Math.PI / 2 - sliceCenter;

    const fullSpinAngle = -(2 * Math.PI * extraFullSpins);

    let delta =
      baseTarget - currentAngle + fullSpinAngle;

    while (delta > -2 * Math.PI) {
      delta -= 2 * Math.PI;
    }

    const targetAngle = currentAngle + delta;

    const duration = 4500;
    const startTime = performance.now();
    const startAngle = currentAngle;

    function easeOut(t) {
      return 1 - Math.pow(1 - t, 4);
    }

    function frame(now) {

      const progress = Math.min(
        (now - startTime) / duration,
        1
      );

      currentAngle =
        startAngle +
        (targetAngle - startAngle) * easeOut(progress);

      drawWheel(currentAngle);

      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        currentAngle = targetAngle;
        drawWheel(currentAngle);
        resolve();
      }
    }

    requestAnimationFrame(frame);
  });
}


// ==========================================
// REWARD FORMATTING
// ==========================================

function formatReward(type, amount) {

  if (type === 'points') {
    return amount === 0
      ? '0 Points'
      : `+${amount} Points`;
  }

  if (type === 'spins') {
    return `+${amount} Bonus Spin${amount === 1 ? '' : 's'}`;
  }

  if (type === 'ruby') {
    return `+${amount} Rub${amount === 1 ? 'y' : 'ies'}`;
  }

  return 'Reward received';
}

function getSliceIndex(type, amount) {

  return SLICES.findIndex(
    slice => slice.type === type && slice.amount === amount
  );
}


// ==========================================
// CENTERED REWARD MESSAGE
// ==========================================

function showReward(type, amount) {

  document.getElementById('resultReward').textContent =
    formatReward(type, amount);

  document.getElementById('resultDescription').textContent =

    type === 'points' && amount === 0

      ? 'No Points were awarded this time. Your spin has been recorded.'

      : 'Your reward has been credited to your Luso account.';

  document.getElementById('confettiRow').textContent =

    amount === 0
      ? '✨'
      : type === 'ruby'
        ? '💎✨💎'
        : '🎉✨🎉';

  rewardOverlay.classList.add('show');

  rewardOverlay.setAttribute('aria-hidden', 'false');
}

function closeReward() {

  rewardOverlay.classList.remove('show');

  rewardOverlay.setAttribute('aria-hidden', 'true');
}

document
  .getElementById('rewardClose')
  .addEventListener('click', closeReward);

rewardOverlay.addEventListener('click', (event) => {

  if (event.target === rewardOverlay) {
    closeReward();
  }
});


// ==========================================
// BALANCE AND BUTTON UPDATES
// ==========================================

function updateControls() {

  const hasSession = Boolean(currentUser);

  const totalSpins =
    balances.weekly + balances.bonus;

  spinsBtn.disabled =
    !hasSession ||
    loading ||
    spinning ||
    totalSpins <= 0;

  pointsBtn.disabled =
    !hasSession ||
    loading ||
    spinning ||
    balances.points < 50;

  if (!hasSession) {

    costNote.textContent =
      'Log in to view your balances and spin.';

  } else {

    costNote.textContent =
      `${totalSpins} spins available. Each Points spin costs 50 Points.`;
  }
}

function updateBalances() {

  document.getElementById('pointsBalance').textContent =
    balances.points.toLocaleString('en-IN');

  document.getElementById('rubiesBalance').textContent =
    balances.rubies.toLocaleString('en-IN');

  document.getElementById('totalSpinsText').textContent =
    (balances.weekly + balances.bonus).toLocaleString('en-IN');

  updateControls();
}


// ==========================================
// FETCH USER BALANCES
// ==========================================

async function refreshBalances() {

  if (!currentUser) return;

  const [profileResult, spinsResult] = await Promise.all([

    supabase
      .from('profiles')
      .select('points, rubies')
      .eq('id', currentUser.id)
      .single(),

    supabase
      .from('user_spins')
      .select('spins_available, weekly_spins_available')
      .eq('user_id', currentUser.id)
      .single()

  ]);

  if (profileResult.error) {
    throw profileResult.error;
  }

  if (spinsResult.error) {
    throw spinsResult.error;
  }

  balances = {

    points: Number(profileResult.data?.points ?? 0),

    rubies: Number(profileResult.data?.rubies ?? 0),

    bonus: Number(spinsResult.data?.spins_available ?? 0),

    weekly: Number(spinsResult.data?.weekly_spins_available ?? 0)
  };

  updateBalances();
}


// ==========================================
// WEEKLY SPIN CHECK
// ==========================================

async function claimWeeklySpin() {

  const { data, error } =
    await supabase.rpc('claim_weekly_spin');

  if (error) {
    throw error;
  }

  if (data?.success !== true) {

    throw new Error(
      data?.message ||
      'Could not check weekly spin eligibility.'
    );
  }
}


// ==========================================
// SPIN HISTORY - LATEST 10
// ==========================================

async function loadHistory() {

  if (!currentUser) return;

  const { data, error } = await supabase

    .from('spin_history')

    .select(
      'reward_type, reward_amount, spin_source, created_at'
    )

    .eq('user_id', currentUser.id)

    .order('created_at', { ascending: false })

    .limit(10);

  if (error) {
    throw error;
  }

  const historyList =
    document.getElementById('historyList');

  historyList.replaceChildren();

  if (!data || data.length === 0) {

    const empty = document.createElement('p');

    empty.className = 'history-empty';

    empty.textContent = 'No spin history yet.';

    historyList.appendChild(empty);

  } else {

    data.forEach((row) => {

      const item = document.createElement('div');

      item.className = 'history-item';

      const reward = document.createElement('span');

      reward.className = 'h-reward';

      reward.textContent = formatReward(
        row.reward_type,
        Number(row.reward_amount ?? 0)
      );

      const meta = document.createElement('div');

      meta.className = 'h-right';

      const source = document.createElement('span');

      source.className = 'h-source';

      const sourceLabel =

        row.spin_source === 'points'
          ? 'Points spin'
          : row.spin_source === 'weekly'
            ? 'Weekly spin'
            : 'Bonus spin';

      source.textContent =
        `${sourceLabel} · ${new Date(row.created_at).toLocaleString(
          'en-IN',
          {
            dateStyle: 'medium',
            timeStyle: 'short'
          }
        )}`;

      meta.appendChild(source);

      item.append(reward, meta);

      historyList.appendChild(item);
    });
  }

  historySection.style.display = 'block';
}


// ==========================================
// HISTORY BUTTON
// ==========================================

async function toggleHistory(show) {

  if (!currentUser) {
    showPopup('login');
    return;
  }

  if (show) {

    historyToggle.disabled = true;

    try {

      await loadHistory();

      historyToggle.setAttribute('aria-expanded', 'true');

      historySection.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest'
      });

    } catch (error) {

      console.error('Could not load spin history:', error);

      showPopup(
        'error',
        'Could not load your spin history. Please try again.'
      );

    } finally {

      historyToggle.disabled = false;
    }

  } else {

    historySection.style.display = 'none';

    historyToggle.setAttribute('aria-expanded', 'false');
  }
}

historyToggle.addEventListener('click', () => {

  toggleHistory(
    historySection.style.display === 'none'
  );
});

document
  .getElementById('historyClose')
  .addEventListener('click', () => toggleHistory(false));


// ==========================================
// LOAD USER DATA
// ==========================================

async function loadUserData(user) {

  currentUser = user || null;

  if (!currentUser) {

    balances = {
      points: 0,
      rubies: 0,
      weekly: 0,
      bonus: 0
    };

    document.getElementById('pointsBalance').textContent = '—';

    document.getElementById('rubiesBalance').textContent = '—';

    document.getElementById('totalSpinsText').textContent = '—';

    historySection.style.display = 'none';

    historyToggle.setAttribute('aria-expanded', 'false');

    updateControls();

    return;
  }

  loading = true;

  updateControls();

  try {

    await claimWeeklySpin();

    await refreshBalances();

  } catch (error) {

    console.error('Coin Spinner account load failed:', error);

    showPopup(
      'error',
      error.message || 'Could not load your Coin Spinner account.'
    );

  } finally {

    loading = false;

    updateControls();
  }
}


// ==========================================
// PERFORM SPIN
// ==========================================

async function performSpin(source) {

  if (spinning || loading) return;

  if (!currentUser) {
    showPopup('login');
    return;
  }

  const totalSpins =
    balances.weekly + balances.bonus;

  if (source === 'weekly_or_bonus' && totalSpins <= 0) {

    showPopup('nospins');

    return;
  }

  if (source === 'points' && balances.points < 50) {

    showPopup(
      'error',
      'You need at least 50 Points to use a Points spin.'
    );

    return;
  }

  // Use weekly spins first, then bonus spins.
  // The existing RPC source values remain unchanged.

  const spinSource =

    source === 'points'
      ? 'points'
      : balances.weekly > 0
        ? 'weekly'
        : 'bonus';

  spinning = true;

  updateControls();

  const activeButton =
    source === 'points' ? pointsBtn : spinsBtn;

  activeButton.classList.add('is-loading');

  if (source === 'points') {
    pointsLoader.style.display = 'flex';
  } else {
    spinsLoader.style.display = 'flex';
  }

  try {

    const { data, error } = await supabase.rpc(
      'do_coin_spin',
      {
        p_spin_source: spinSource
      }
    );

    if (error) {
      throw error;
    }

    if (!data || data.success !== true) {

      throw new Error(
        data?.message || 'The spin was not accepted.'
      );
    }

    const rewardType = data.reward_type;

    const rewardAmount = Number(
      data.reward_amount ?? data.amount ?? 0
    );

    const sliceIndex =
      getSliceIndex(rewardType, rewardAmount);

    if (sliceIndex < 0) {

      throw new Error(
        'The database returned an unrecognized reward. Please contact support.'
      );
    }

    await animateToSlice(sliceIndex);

    await refreshBalances();

    showReward(rewardType, rewardAmount);

    if (historySection.style.display !== 'none') {
      await loadHistory();
    }

  } catch (error) {

    console.error('Coin Spinner error:', error);

    showPopup(
      'error',
      error.message || 'Could not process your spin. Please try again.'
    );

    try {

      await refreshBalances();

    } catch (refreshError) {

      console.error(
        'Could not refresh balances:',
        refreshError
      );
    }

  } finally {

    spinning = false;

    spinsLoader.style.display = 'none';

    pointsLoader.style.display = 'none';

    spinsBtn.classList.remove('is-loading');

    pointsBtn.classList.remove('is-loading');

    updateControls();
  }
}


// ==========================================
// BUTTON EVENTS
// ==========================================

spinsBtn.addEventListener('click', () => {

  performSpin('weekly_or_bonus');

});

pointsBtn.addEventListener('click', () => {

  performSpin('points');

});


// ==========================================
// AUTHENTICATION LISTENER
// ==========================================

supabase.auth.onAuthStateChange((event, session) => {

  if (
    event === 'INITIAL_SESSION' ||
    event === 'SIGNED_IN'
  ) {

    setTimeout(() => {

      loadUserData(session?.user || null);

    }, 0);

  } else if (event === 'SIGNED_OUT') {

    currentUser = null;

    balances = {
      points: 0,
      rubies: 0,
      weekly: 0,
      bonus: 0
    };

    document.getElementById('pointsBalance').textContent = '—';

    document.getElementById('rubiesBalance').textContent = '—';

    document.getElementById('totalSpinsText').textContent = '—';

    historySection.style.display = 'none';

    historyToggle.setAttribute('aria-expanded', 'false');

    updateControls();
  }
});


// ==========================================
// INITIALIZE
// ==========================================

drawWheel(0);

updateControls();
