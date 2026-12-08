import { supabase } from "/js/supabase.js";

// Keep this order aligned with the reward ranges in public.do_coin_spin().
const SLICES = [
  { label: '+25 Points', type: 'points', amount: 25, color: '#1a1f35', text: '#7eb8f7' },
  { label: '+1 Spin',    type: 'spins',  amount: 1,  color: '#2a1a10', text: '#ffb830' },
  { label: '+50 Points', type: 'points', amount: 50, color: '#0f2a1a', text: '#22d07a' },
  { label: '+1 Ruby',    type: 'ruby',   amount: 1,  color: '#1a1220', text: '#cc88ff' },
  { label: '+100 Points',type: 'points', amount: 100,color: '#1a1025', text: '#ff88cc' },
  { label: '+2 Spins',   type: 'spins',  amount: 2,  color: '#0d1f2d', text: '#55ccff' },
  { label: '+250 Points',type: 'points', amount: 250,color: '#2a1508', text: '#ff9955' },
  { label: '0 Points',   type: 'points', amount: 0,  color: '#1a1f35', text: '#7eb8f7' }
];

const NUM_SLICES = SLICES.length;
const SLICE_ARC = (2 * Math.PI) / NUM_SLICES;

let currentAngle = 0;
let spinning = false;
let currentUser = null;
let balances = { points: 0, rubies: 0, weekly: 0, bonus: 0 };
let loading = false;

const canvas = document.getElementById('wheelCanvas');
const ctx = canvas.getContext('2d');
const spinBtn = document.getElementById('spinBtn');
const btnText = spinBtn.querySelector('.btn-text');
const btnLoader = document.getElementById('btnLoader');
const sourceSelect = document.getElementById('spinSource');
const costNote = document.getElementById('spinCostNote');
const resultPanel = document.getElementById('resultPanel');
const historySection = document.getElementById('historySection');
const popup = document.getElementById('spinPopup');
const popupIcon = document.getElementById('popupIcon');
const popupTitle = document.getElementById('popupTitle');
const popupMsg = document.getElementById('popupMsg');
const popupClose = document.getElementById('popupClose');

function showPopup(type, customMessage = '') {
  const messages = {
    login: ['🔒', 'Login required', 'Log in to your Luso account to use the Coin Spinner.', 'Login'],
    nospins: ['🎯', 'No spins available', 'You have no eligible spins. You can use a weekly spin, a bonus spin, or spend 50 Points if you have enough.', 'Got it'],
    error: ['⚠️', 'Spin unsuccessful', customMessage || 'The spin could not be processed. Please refresh and try again.', 'Close']
  };
  const [icon, title, message, button] = messages[type] || messages.error;
  popupIcon.textContent = icon;
  popupTitle.textContent = title;
  popupMsg.textContent = message;
  popupClose.textContent = button;
  popupClose.onclick = () => {
    hidePopup();
    if (type === 'login') {
      document.querySelector('.auth-login-btn, .login-btn, [data-auth="login"]')?.click();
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

function animateToSlice(targetIndex) {
  return new Promise((resolve) => {
    const extraFullSpins = 5 + Math.floor(Math.random() * 4);
    const sliceCenter = targetIndex * SLICE_ARC + SLICE_ARC / 2;
    const baseTarget = -Math.PI / 2 - sliceCenter;
    const fullSpinAngle = -(2 * Math.PI * extraFullSpins);
    let delta = baseTarget - currentAngle + fullSpinAngle;

    while (delta > -2 * Math.PI) delta -= 2 * Math.PI;

    const targetAngle = currentAngle + delta;
    const duration = 4500;
    const startTime = performance.now();
    const startAngle = currentAngle;

    function easeOut(t) {
      return 1 - Math.pow(1 - t, 4);
    }

    function frame(now) {
      const progress = Math.min((now - startTime) / duration, 1);
      currentAngle = startAngle + (targetAngle - startAngle) * easeOut(progress);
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

function formatReward(type, amount) {
  if (type === 'points') return amount === 0 ? '0 Points' : `+${amount} Points`;
  if (type === 'spins') return `+${amount} Bonus Spin${amount === 1 ? '' : 's'}`;
  if (type === 'ruby') return `+${amount} Ruby${amount === 1 ? '' : 'ies'}`;
  return 'Reward received';
}

function getSliceIndex(type, amount) {
  return SLICES.findIndex(slice => slice.type === type && slice.amount === amount);
}

function showResult(type, amount) {
  const reward = formatReward(type, amount);
  document.getElementById('resultReward').textContent = reward;
  document.getElementById('resultDescription').textContent =
    type === 'points' && amount === 0
      ? 'No Points were awarded this time. Your spin has been recorded.'
      : 'Your reward has been credited to your Luso account.';
  document.getElementById('confettiRow').textContent =
    amount === 0 ? '✨' : type === 'ruby' ? '💎✨💎' : '🎉✨🎉';
  resultPanel.style.display = 'block';
  resultPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function selectedSourceAvailable(source) {
  if (source === 'weekly') return balances.weekly > 0;
  if (source === 'bonus') return balances.bonus > 0;
  if (source === 'points') return balances.points >= 50;
  return false;
}

function updateControls() {
  const source = sourceSelect.value;
  const hasSession = Boolean(currentUser);
  const available = selectedSourceAvailable(source);

  sourceSelect.disabled = !hasSession || loading || spinning;
  spinBtn.disabled = !hasSession || loading || spinning || !available;

  if (!hasSession) {
    costNote.textContent = 'Log in to view your balances and spin.';
  } else if (source === 'weekly') {
    costNote.textContent = balances.weekly > 0 ? 'This spin uses 1 weekly free spin.' : 'No weekly free spin available.';
  } else if (source === 'bonus') {
    costNote.textContent = balances.bonus > 0 ? 'This spin uses 1 bonus spin.' : 'No bonus spins available.';
  } else {
    costNote.textContent = balances.points >= 50 ? 'This spin costs 50 Points.' : 'You need at least 50 Points for this spin.';
  }

  if (!spinning && !loading) {
    btnText.textContent = available ? 'Spin Now' : 'Unavailable';
    btnText.style.display = 'inline';
    btnLoader.style.display = 'none';
  }
}

function updateBalances() {
  document.getElementById('pointsBalance').textContent = balances.points.toLocaleString('en-IN');
  document.getElementById('rubiesBalance').textContent = balances.rubies.toLocaleString('en-IN');
  document.getElementById('weeklySpinsText').textContent = balances.weekly;
  document.getElementById('bonusSpinsText').textContent = balances.bonus;
  updateControls();
}

async function refreshBalances() {
  if (!currentUser) return;

  const [profileResult, spinsResult] = await Promise.all([
    supabase.from('profiles').select('points, rubies').eq('id', currentUser.id).single(),
    supabase.from('user_spins').select('spins_available, weekly_spins_available').eq('user_id', currentUser.id).single()
  ]);

  if (profileResult.error) throw profileResult.error;
  if (spinsResult.error) throw spinsResult.error;

  balances = {
    points: Number(profileResult.data?.points ?? 0),
    rubies: Number(profileResult.data?.rubies ?? 0),
    bonus: Number(spinsResult.data?.spins_available ?? 0),
    weekly: Number(spinsResult.data?.weekly_spins_available ?? 0)
  };
  updateBalances();
}

async function claimWeeklySpin() {
  const { data, error } = await supabase.rpc('claim_weekly_spin');
  if (error) throw error;
  if (data?.success !== true) {
    throw new Error(data?.message || 'Could not check weekly spin eligibility.');
  }
  return data;
}

async function loadHistory() {
  if (!currentUser) return;

  const { data, error } = await supabase
    .from('spin_history')
    .select('reward_type, reward_amount, spin_source, created_at')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) {
    console.error('Could not load spin history:', error);
    return;
  }

  if (!data || data.length === 0) {
    historySection.style.display = 'none';
    return;
  }

  const historyList = document.getElementById('historyList');
  historyList.replaceChildren();

  data.forEach((row) => {
    const item = document.createElement('div');
    item.className = 'history-item';

    const reward = document.createElement('span');
    reward.className = 'h-reward';
    reward.textContent = formatReward(row.reward_type, Number(row.reward_amount ?? 0));

    const meta = document.createElement('div');
    meta.className = 'h-right';

    const source = document.createElement('span');
    source.className = 'h-source';
    source.textContent = `${row.spin_source || 'spin'} · ${new Date(row.created_at).toLocaleDateString('en-IN')}`;

    meta.appendChild(source);
    item.append(reward, meta);
    historyList.appendChild(item);
  });

  historySection.style.display = 'block';
}

async function loadUserData(user) {
  currentUser = user || null;

  if (!currentUser) {
    balances = { points: 0, rubies: 0, weekly: 0, bonus: 0 };
    document.getElementById('pointsBalance').textContent = '—';
    document.getElementById('rubiesBalance').textContent = '—';
    document.getElementById('weeklySpinsText').textContent = '—';
    document.getElementById('bonusSpinsText').textContent = '—';
    historySection.style.display = 'none';
    updateControls();
    return;
  }

  loading = true;
  updateControls();

  try {
    // This checks weekly eligibility once per IST week. The database enforces the rule.
    await claimWeeklySpin();
    await refreshBalances();
    await loadHistory();
  } catch (error) {
    console.error('Coin Spinner account load failed:', error);
    showPopup('error', error.message || 'Could not load your Coin Spinner account.');
  } finally {
    loading = false;
    updateControls();
  }
}

sourceSelect.addEventListener('change', updateControls);

spinBtn.addEventListener('click', async () => {
  if (spinning || loading) return;

  if (!currentUser) {
    showPopup('login');
    return;
  }

  const source = sourceSelect.value;
  if (!selectedSourceAvailable(source)) {
    showPopup('nospins');
    return;
  }

  spinning = true;
  spinBtn.disabled = true;
  sourceSelect.disabled = true;
  btnText.style.display = 'none';
  btnLoader.style.display = 'flex';
  resultPanel.style.display = 'none';

  try {
    const { data, error } = await supabase.rpc('do_coin_spin', {
      p_spin_source: source
    });

    if (error) throw error;
    if (!data || data.success !== true) {
      throw new Error(data?.message || 'The spin was not accepted.');
    }

    const rewardType = data.reward_type;
    const rewardAmount = Number(data.reward_amount ?? data.amount ?? 0);
    const sliceIndex = getSliceIndex(rewardType, rewardAmount);

    if (sliceIndex < 0) {
      throw new Error('The database returned an unrecognized reward. Please contact support.');
    }

    // The database has already selected and credited the reward. The wheel only visualizes it.
    await animateToSlice(sliceIndex);
    showResult(rewardType, rewardAmount);
    await refreshBalances();
    await loadHistory();
  } catch (error) {
    console.error('Coin Spinner error:', error);
    showPopup('error', error.message || 'Could not process your spin. Please try again.');
    try {
      await refreshBalances();
    } catch (refreshError) {
      console.error('Could not refresh balances:', refreshError);
    }
  } finally {
    spinning = false;
    btnText.style.display = 'inline';
    btnLoader.style.display = 'none';
    updateControls();
  }
});

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
    // Defer Supabase queries until the auth callback has returned.
    setTimeout(() => loadUserData(session?.user || null), 0);
  } else if (event === 'SIGNED_OUT') {
    currentUser = null;
    balances = { points: 0, rubies: 0, weekly: 0, bonus: 0 };
    document.getElementById('pointsBalance').textContent = '—';
    document.getElementById('rubiesBalance').textContent = '—';
    document.getElementById('weeklySpinsText').textContent = '—';
    document.getElementById('bonusSpinsText').textContent = '—';
    historySection.style.display = 'none';
    updateControls();
  }
});

drawWheel(0);
updateControls();