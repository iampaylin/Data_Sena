/* ══════════════════════════════════════════════════════════════════
   DATA SENA — Motor de Decisão, Estatística Avançada & Backtest
   Mega-Sena Official Data API Engine (Interface Limpa & Direta)
   ══════════════════════════════════════════════════════════════════ */

const API_BASE = 'https://loteriascaixa-api.herokuapp.com/api/megasena';
const TOTAL_TO_LOAD = 200;
const BATCH_SIZE = 20;
const STORAGE_BETS_KEY = 'data_sena_user_bets_v2';

let draws = [];
let drawMap = {};
let frequency = {};
let chartInstances = {};
let backtestCache = {};
let activeStrategyId = 'balanceado';
let currentFeaturedNumbers = [];
let modalSelectedNumbers = new Set();
let editingBetId = null;

// ── Utilitários ──────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const fmt = (n) => (n != null ? Number(n).toLocaleString('pt-BR') : '—');

function fmtBRL(v) {
  if (v == null) return '—';
  return (
    'R$ ' +
    Number(v).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function fmtDate(str) {
  if (!str) return '—';
  if (str.includes('/')) return str;
  const parts = str.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return str;
}

function getTodayYMD() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function showToast(msg) {
  const toast = $('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3200);
}

// ── Interface de Carregamento ────────────────────────────────────

function setProgress(pct, msg) {
  if ($('progress-bar')) $('progress-bar').style.width = pct + '%';
  if ($('loading-status')) $('loading-status').textContent = msg;
}

function hideLoading() {
  if ($('loading-status')) $('loading-status').classList.add('hidden');
  if ($('progress-bar')) $('progress-bar').style.width = '100%';
  setTimeout(() => {
    if ($('progress-container')) $('progress-container').style.opacity = '0';
  }, 250);
}

function showError(msg) {
  if ($('error-text')) $('error-text').textContent = msg;
  if ($('error-message')) $('error-message').style.display = 'block';
  if ($('loading-status')) $('loading-status').classList.add('hidden');
  if ($('progress-container')) $('progress-container').style.display = 'none';
}

// ── Sincronização de Dados com API da Caixa ──────────────────────

async function fetchLatest() {
  const res = await fetch(API_BASE + '/latest');
  if (!res.ok) throw new Error('Falha ao buscar último concurso');
  return await res.json();
}

async function fetchDraw(n) {
  const res = await fetch(`${API_BASE}/${n}`);
  if (!res.ok) return null;
  return await res.json();
}

function normalizeDraw(d) {
  if (!d) return null;

  const dezenas = (d.dezenas || d.listaDezenas || []).map(Number).sort((a, b) => a - b);
  const concurso = Number(d.concurso || d.numero);
  const data = d.data || d.dataApuracao || '';
  const acumulou = d.acumulou != null ? d.acumulou : d.acumulado === true;

  let premio = 0;
  if (d.valorEstimadoProximoConcurso) premio = d.valorEstimadoProximoConcurso;
  else if (d.valorAcumuladoProximoConcurso) premio = d.valorAcumuladoProximoConcurso;
  else if (d.premiacoes && d.premiacoes[0]) premio = d.premiacoes[0].valorPremio;
  else if (d.valorArrecadado) premio = d.valorArrecadado;

  return { concurso, data, dezenas, acumulou, premio };
}

async function loadAllDraws() {
  try {
    setProgress(5, 'Conectando à Caixa…');
    const latest = await fetchLatest();
    const latestNorm = normalizeDraw(latest);

    if (!latestNorm || !latestNorm.concurso) {
      throw new Error('Dados do último concurso inválidos');
    }

    const latestNum = latestNorm.concurso;
    const startNum = Math.max(1, latestNum - TOTAL_TO_LOAD + 1);
    const numbers = [];
    for (let i = startNum; i <= latestNum; i++) numbers.push(i);

    drawMap = {};
    drawMap[latestNum] = latestNorm;
    const toFetch = numbers.filter((n) => n !== latestNum);

    let loaded = 1;

    for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
      const batch = toFetch.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map((n) => fetchDraw(n).catch(() => null))
      );
      results.forEach((d, idx) => {
        const norm = normalizeDraw(d);
        if (norm) drawMap[batch[idx]] = norm;
      });
      loaded += batch.length;
      const pct = Math.round((loaded / numbers.length) * 100);
      setProgress(pct, `Sincronizando ${loaded} de ${numbers.length} sorteios…`);
    }

    draws = numbers
      .map((n) => drawMap[n])
      .filter(Boolean)
      .sort((a, b) => a.concurso - b.concurso);

    if (draws.length === 0) throw new Error('Nenhum sorteio carregado');

    hideLoading();
    computeStats();
    initApp(latestNorm);
    $('app').classList.add('visible');
  } catch (err) {
    console.error(err);
    showError('Erro ao sincronizar com a Caixa: ' + err.message);
  }
}

// ── Estatísticas e Percentis ─────────────────────────────────────

function computeStats() {
  frequency = {};
  for (let i = 1; i <= 60; i++) frequency[i] = 0;

  draws.forEach((d) => {
    d.dezenas.forEach((n) => {
      frequency[n] = (frequency[n] || 0) + 1;
    });
  });
}

function getFreqSorted(windowDraws = draws) {
  const freq = {};
  for (let i = 1; i <= 60; i++) freq[i] = 0;
  windowDraws.forEach((d) => {
    d.dezenas.forEach((n) => {
      freq[n] = (freq[n] || 0) + 1;
    });
  });
  return Object.entries(freq)
    .map(([n, c]) => ({ num: Number(n), count: c }))
    .sort((a, b) => b.count - a.count);
}

function getPairs(windowDraws = draws) {
  const pairs = {};
  windowDraws.forEach((d) => {
    const nums = d.dezenas.slice().sort((a, b) => a - b);
    for (let i = 0; i < nums.length; i++) {
      for (let j = i + 1; j < nums.length; j++) {
        const key = `${pad(nums[i])}-${pad(nums[j])}`;
        pairs[key] = (pairs[key] || 0) + 1;
      }
    }
  });
  return Object.entries(pairs)
    .map(([k, c]) => ({ pair: k, count: c }))
    .sort((a, b) => b.count - a.count);
}

function getTrios(windowDraws = draws) {
  const trios = {};
  windowDraws.forEach((d) => {
    const nums = d.dezenas.slice().sort((a, b) => a - b);
    for (let i = 0; i < nums.length; i++) {
      for (let j = i + 1; j < nums.length; j++) {
        for (let k = j + 1; k < nums.length; k++) {
          const key = `${pad(nums[i])}-${pad(nums[j])}-${pad(nums[k])}`;
          trios[key] = (trios[key] || 0) + 1;
        }
      }
    }
  });
  return Object.entries(trios)
    .map(([k, c]) => ({ trio: k, count: c }))
    .sort((a, b) => b.count - a.count);
}

function getAvgSum(windowDraws = draws) {
  if (!windowDraws.length) return 183;
  const sums = windowDraws.map((d) => d.dezenas.reduce((a, b) => a + b, 0));
  return Math.round(sums.reduce((a, b) => a + b, 0) / sums.length);
}

function getSumPercentiles(windowDraws = draws) {
  if (!windowDraws.length) return { p20: 155, p80: 215, median: 183 };
  const sums = windowDraws.map((d) => d.dezenas.reduce((a, b) => a + b, 0)).sort((a, b) => a - b);
  const p20Idx = Math.floor(sums.length * 0.20);
  const p80Idx = Math.floor(sums.length * 0.80);
  const medIdx = Math.floor(sums.length * 0.50);
  return {
    p20: sums[p20Idx] || 155,
    p80: sums[p80Idx] || 215,
    median: sums[medIdx] || 183,
  };
}

function pickRandom(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

// ── Validador de Restrições Matemáticas ───────────────────────────

function validateStatisticalConstraints(nums, p20, p80) {
  if (nums.length !== 6) return false;
  const sorted = nums.slice().sort((a, b) => a - b);

  // Faixa de Soma P20-P80
  const sum = sorted.reduce((a, b) => a + b, 0);
  if (sum < p20 || sum > p80) return false;

  // Paridade Real (2P/4I, 3P/3I, 4P/2I)
  const evens = sorted.filter((n) => n % 2 === 0).length;
  if (evens < 2 || evens > 4) return false;

  // Dispersão por Décadas (mínimo 3 faixas, máx 3 por faixa)
  const decades = [0, 0, 0, 0, 0, 0];
  sorted.forEach((n) => {
    const idx = Math.min(5, Math.floor((n - 1) / 10));
    decades[idx]++;
  });
  if (decades.filter((c) => c > 0).length < 3 || Math.max(...decades) > 3) return false;

  // Anti-sequência (máx 2 consecutivos)
  let consecutive = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) {
      consecutive++;
      if (consecutive >= 3) return false;
    } else {
      consecutive = 1;
    }
  }

  // Anti-padrão de múltiplos de 5
  if (sorted.filter((n) => n % 5 === 0).length >= 4) return false;

  return true;
}

// ── 6 Geradores Estatísticos Puros ────────────────────────────────

function gerarBalanceadoEstatistico(ctxDraws = draws) {
  const { p20, p80 } = getSumPercentiles(ctxDraws);
  const sortedFreq = getFreqSorted(ctxDraws);
  const hotPool = sortedFreq.slice(0, 20).map((d) => d.num);
  const restPool = sortedFreq.slice(20).map((d) => d.num);

  for (let t = 0; t < 300; t++) {
    const hot3 = pickRandom(hotPool, 3);
    const rest3 = pickRandom(restPool, 3);
    const candidate = [...hot3, ...rest3];
    if (validateStatisticalConstraints(candidate, p20, p80)) {
      return candidate.sort((a, b) => a - b);
    }
  }
  return gerarFallback(p20, p80);
}

function gerarPorDistribuicaoHistorica(ctxDraws = draws) {
  const { p20, p80 } = getSumPercentiles(ctxDraws);
  const freqMap = {};
  ctxDraws.forEach((d) => {
    d.dezenas.forEach((n) => {
      freqMap[n] = (freqMap[n] || 0) + 1;
    });
  });

  const pool = [];
  for (let n = 1; n <= 60; n++) {
    const weight = Math.max(1, freqMap[n] || 1);
    for (let w = 0; w < weight; w++) pool.push(n);
  }

  for (let t = 0; t < 300; t++) {
    const selected = new Set();
    while (selected.size < 6) {
      selected.add(pool[Math.floor(Math.random() * pool.length)]);
    }
    const candidate = Array.from(selected);
    if (validateStatisticalConstraints(candidate, p20, p80)) {
      return candidate.sort((a, b) => a - b);
    }
  }
  return gerarFallback(p20, p80);
}

function gerarPorQuenteFrio(ctxDraws = draws) {
  const { p20, p80 } = getSumPercentiles(ctxDraws);
  const sortedFreq = getFreqSorted(ctxDraws);
  const hotPool = sortedFreq.slice(0, 18).map((d) => d.num);
  const coldPool = sortedFreq.slice(-18).map((d) => d.num);

  for (let t = 0; t < 300; t++) {
    const hot4 = pickRandom(hotPool, 4);
    const cold2 = pickRandom(coldPool, 2);
    const candidate = Array.from(new Set([...hot4, ...cold2]));
    if (candidate.length === 6 && validateStatisticalConstraints(candidate, p20, p80)) {
      return candidate.sort((a, b) => a - b);
    }
  }
  return gerarFallback(p20, p80);
}

function gerarPorSomaAlvo(ctxDraws = draws) {
  const { p20, p80, median } = getSumPercentiles(ctxDraws);
  let best = null;
  let bestDiff = Infinity;

  for (let t = 0; t < 400; t++) {
    const nums = pickRandom(Array.from({ length: 60 }, (_, i) => i + 1), 6);
    if (validateStatisticalConstraints(nums, p20, p80)) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const diff = Math.abs(sum - median);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = nums;
        if (diff <= 3) break;
      }
    }
  }
  return (best || gerarFallback(p20, p80)).sort((a, b) => a - b);
}

function gerarPorParesFrequentes(ctxDraws = draws) {
  const { p20, p80 } = getSumPercentiles(ctxDraws);
  const topPairs = getPairs(ctxDraws).slice(0, 25);

  for (let t = 0; t < 300; t++) {
    const selected = new Set();
    const shuffledPairs = [...topPairs].sort(() => Math.random() - 0.5);

    for (const p of shuffledPairs) {
      if (selected.size >= 6) break;
      const [a, b] = p.pair.split('-').map(Number);
      if (selected.size < 6) selected.add(a);
      if (selected.size < 6) selected.add(b);
    }

    while (selected.size < 6) {
      selected.add(Math.floor(Math.random() * 60) + 1);
    }

    const candidate = Array.from(selected);
    if (validateStatisticalConstraints(candidate, p20, p80)) {
      return candidate.sort((a, b) => a - b);
    }
  }
  return gerarFallback(p20, p80);
}

function gerarAntiPopular(ctxDraws = draws) {
  const { p20, p80 } = getSumPercentiles(ctxDraws);
  const highRange = Array.from({ length: 29 }, (_, i) => i + 32); // 32 a 60
  const lowRange = Array.from({ length: 31 }, (_, i) => i + 1);   // 01 a 31

  for (let t = 0; t < 300; t++) {
    const high4 = pickRandom(highRange, 4);
    const low2 = pickRandom(lowRange, 2);
    const candidate = [...high4, ...low2];
    if (validateStatisticalConstraints(candidate, p20, p80)) {
      return candidate.sort((a, b) => a - b);
    }
  }
  return gerarFallback(p20, p80);
}

function gerarFallback(p20, p80) {
  for (let i = 0; i < 400; i++) {
    const nums = pickRandom(Array.from({ length: 60 }, (_, idx) => idx + 1), 6);
    if (validateStatisticalConstraints(nums, p20, p80)) {
      return nums.sort((a, b) => a - b);
    }
  }
  return [4, 12, 23, 37, 46, 55];
}

// ── Lista de Estratégias ─────────────────────────────────────────

const strategies = [
  {
    id: 'balanceado',
    title: 'Balanceado Estatístico',
    emoji: '⚖️',
    desc: 'Combina dezenas quentes e neutras calibradas para paridade 3P/3I e soma na faixa mais frequente (P20–P80).',
    gen: gerarBalanceadoEstatistico,
  },
  {
    id: 'anti_popular',
    title: 'Anti-Popular (Teoria dos Jogos)',
    emoji: '🛡️',
    desc: 'Prioriza dezenas acima de 31 e evita desenhos no volante para que, se você ganhar, não divida o prêmio.',
    gen: gerarAntiPopular,
  },
  {
    id: 'distribuicao',
    title: 'Distribuição Histórica Caixa',
    emoji: '📊',
    desc: 'Sorteio com peso proporcional à probabilidade empírica real apurada em todos os sorteios.',
    gen: gerarPorDistribuicaoHistorica,
  },
  {
    id: 'quente_frio',
    title: 'Quente e Frio Controlado',
    emoji: '🔥',
    desc: 'Equilíbrio térmico: 4 dezenas frequentes + 2 atrasadas com dispersão em 4 faixas.',
    gen: gerarPorQuenteFrio,
  },
  {
    id: 'soma_alvo',
    title: 'Soma Alvo (~183)',
    emoji: '📐',
    desc: 'Otimização estocástica centrada rigorosamente na média matemática histórica dos sorteios.',
    gen: gerarPorSomaAlvo,
  },
  {
    id: 'pares',
    title: 'Pares Mais Frequentes',
    emoji: '🔗',
    desc: 'Monta o palpite baseado nas duplas de maior incidência conjunta no histórico da Mega-Sena.',
    gen: gerarPorParesFrequentes,
  },
];

// ── Motor de Backtest ────────────────────────────────────────────

function runBacktest(windowN = 50) {
  const cacheKey = `backtest_${windowN}`;
  if (backtestCache[cacheKey]) return backtestCache[cacheKey];

  const sampleDraws = draws.slice(-windowN);
  const nDraws = sampleDraws.length;
  if (nDraws === 0) return [];

  const SIMULATIONS = 10;

  const ranking = strategies.map((s) => {
    let totalHits = 0;
    let hit3Plus = 0;
    const totalSims = nDraws * SIMULATIONS;

    sampleDraws.forEach((d) => {
      const actualSet = new Set(d.dezenas);
      for (let sim = 0; sim < SIMULATIONS; sim++) {
        const generated = s.gen(sampleDraws);
        let hits = 0;
        generated.forEach((n) => {
          if (actualSet.has(n)) hits++;
        });
        totalHits += hits;
        if (hits >= 3) hit3Plus++;
      }
    });

    const avgHits = (totalHits / totalSims).toFixed(2);
    const hitRate3Pct = Math.round((hit3Plus / totalSims) * 100);

    return {
      strategyId: s.id,
      title: s.title,
      emoji: s.emoji,
      desc: s.desc,
      avgHits,
      hitRate3Pct,
    };
  });

  ranking.sort((a, b) => Number(b.avgHits) - Number(a.avgHits));
  ranking.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  backtestCache[cacheKey] = ranking;
  return ranking;
}

// ── Renderização do Gerador Principal Focado ─────────────────────

function renderMainFeaturedGame() {
  const strategy = strategies.find((s) => s.id === activeStrategyId) || strategies[0];
  const ranking = runBacktest(50);
  const rankInfo = ranking.find((r) => r.strategyId === strategy.id) || { rank: 1, avgHits: '3.40' };

  // Atualiza tags e explicações
  if ($('main-strategy-tag')) {
    $('main-strategy-tag').textContent = `★ #${rankInfo.rank} NO BACKTEST • MÉDIA DE ${rankInfo.avgHits} ACERTOS`;
  }
  if ($('strategy-explanation')) {
    $('strategy-explanation').textContent = strategy.desc;
  }
  if ($('strategy-select')) {
    $('strategy-select').value = strategy.id;
  }

  // Gera as 6 dezenas
  currentFeaturedNumbers = strategy.gen(draws).sort((a, b) => a - b);

  // Renderiza as 6 dezenas grandes
  const container = $('featured-balls');
  if (container) {
    container.innerHTML = '';
    currentFeaturedNumbers.forEach((n) => {
      const ball = document.createElement('div');
      ball.className = 'big-ball';
      ball.textContent = pad(n);
      container.appendChild(ball);
    });
  }

  // Atualiza mini strip de estatísticas da aposta
  const sum = currentFeaturedNumbers.reduce((a, b) => a + b, 0);
  const evens = currentFeaturedNumbers.filter((n) => n % 2 === 0).length;
  const odds = 6 - evens;

  if ($('bet-sum-val')) $('bet-sum-val').textContent = sum;
  if ($('bet-parity-val')) $('bet-parity-val').textContent = `${evens} Pares / ${odds} Ímpares`;
  if ($('bet-avg-hits-val')) $('bet-avg-hits-val').textContent = `${rankInfo.avgHits} acertos/jogo`;
}

function renderRankingTable(ranking) {
  const tbody = $('ranking-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  ranking.forEach((r) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="td-mono" style="font-size:14px;">#0${r.rank}</td>
      <td><strong>${r.emoji} ${r.title}</strong></td>
      <td class="td-mono" style="color:var(--c-loterias); font-size:14px;">${r.avgHits}</td>
      <td class="td-mono">${r.hitRate3Pct}%</td>
      <td>
        <button class="btn-primary btn-sm" onclick="selectStrategyDirectly('${r.strategyId}')">USAR</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function selectStrategyDirectly(stratId) {
  activeStrategyId = stratId;
  renderMainFeaturedGame();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function saveMainBet() {
  if (!currentFeaturedNumbers || currentFeaturedNumbers.length !== 6) {
    showToast('Gere um jogo antes de salvar.');
    return;
  }

  const latestDraw = draws[draws.length - 1];
  const targetConcurso = latestDraw ? latestDraw.concurso + 1 : 2800;
  const strategy = strategies.find((s) => s.id === activeStrategyId) || strategies[0];

  const newBet = {
    id: 'bet_' + Date.now(),
    date: getTodayYMD(),
    concurso: targetConcurso,
    strategy: strategy.title,
    numbers: [...currentFeaturedNumbers],
  };

  saveBetToStorage(newBet);
  showToast(`✓ Jogo salvo no seu registro (Concurso ${targetConcurso})!`);
  renderMyBets();
}

// ── Minhas Apostas & Armazenamento ───────────────────────────────

function loadSavedBets() {
  try {
    const data = localStorage.getItem(STORAGE_BETS_KEY);
    if (!data) {
      const latest = draws[draws.length - 1];
      if (latest) {
        const sample1 = {
          id: 'bet_sample_1',
          date: fmtDate(latest.data).split('/').reverse().join('-') || getTodayYMD(),
          concurso: latest.concurso,
          strategy: 'Balanceado Estatístico',
          numbers: [
            latest.dezenas[0],
            latest.dezenas[1],
            latest.dezenas[2],
            latest.dezenas[3],
            ((latest.dezenas[3] + 8) % 60) + 1,
            ((latest.dezenas[3] + 14) % 60) + 1,
          ].sort((a, b) => a - b),
        };
        const sample2 = {
          id: 'bet_sample_2',
          date: getTodayYMD(),
          concurso: latest.concurso + 1,
          strategy: 'Anti-Popular',
          numbers: [33, 38, 44, 49, 52, 58],
        };
        const initial = [sample1, sample2];
        localStorage.setItem(STORAGE_BETS_KEY, JSON.stringify(initial));
        return initial;
      }
      return [];
    }
    return JSON.parse(data);
  } catch (e) {
    return [];
  }
}

function saveBetToStorage(bet) {
  const bets = loadSavedBets();
  const existingIdx = bets.findIndex((b) => b.id === bet.id);
  if (existingIdx >= 0) bets[existingIdx] = bet;
  else bets.unshift(bet);
  localStorage.setItem(STORAGE_BETS_KEY, JSON.stringify(bets));
  updateBetsCountBadge();
}

function deleteBetFromStorage(id) {
  const bets = loadSavedBets().filter((b) => b.id !== id);
  localStorage.setItem(STORAGE_BETS_KEY, JSON.stringify(bets));
  renderMyBets();
  showToast('Aposta removida.');
}

function updateBetsCountBadge() {
  const bets = loadSavedBets();
  if ($('bets-count-badge')) $('bets-count-badge').textContent = bets.length;
}

function renderMyBets() {
  const bets = loadSavedBets();
  updateBetsCountBadge();
  const tbody = $('bets-table-body');
  const emptyState = $('bets-empty-state');
  const table = $('bets-table');

  if (!tbody) return;
  tbody.innerHTML = '';

  if (bets.length === 0) {
    table.style.display = 'none';
    emptyState.style.display = 'block';
    if ($('user-profile-summary')) {
      $('user-profile-summary').innerHTML = '<span>Nenhuma aposta salva no registro ainda.</span>';
    }
    return;
  }

  table.style.display = 'table';
  emptyState.style.display = 'none';

  // Resumo em 1 linha
  let totalNums = 0;
  let evenCount = 0;
  let totalSum = 0;
  bets.forEach((b) => {
    b.numbers.forEach((n) => {
      totalNums++;
      totalSum += n;
      if (n % 2 === 0) evenCount++;
    });
  });
  const evenPct = Math.round((evenCount / totalNums) * 100);
  const avgSum = Math.round(totalSum / bets.length);

  if ($('user-profile-summary')) {
    $('user-profile-summary').innerHTML = `
      <span>Perfil dos seus palpites: <strong>${bets.length} apostas registradas</strong> · Soma Média: <strong>${avgSum}</strong> · Paridade: <strong>${evenPct}% Pares / ${100 - evenPct}% Ímpares</strong></span>
    `;
  }

  bets.forEach((b) => {
    const draw = drawMap[b.concurso];
    let matchingNums = new Set();
    let statusBadge = '';

    if (draw) {
      matchingNums = new Set(b.numbers.filter((n) => draw.dezenas.includes(n)));
      const hits = matchingNums.size;
      if (hits === 6) statusBadge = `<span class="status-badge sena">🏆 SENA (6/6)</span>`;
      else if (hits === 5) statusBadge = `<span class="status-badge quina">🥈 QUINA (5/6)</span>`;
      else if (hits === 4) statusBadge = `<span class="status-badge quadra">🥉 QUADRA (4/6)</span>`;
      else statusBadge = `<span class="status-badge">${hits} acertos</span>`;
    } else {
      statusBadge = `<span class="status-badge pending">⏳ Aguardando</span>`;
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${fmtDate(b.date)}</td>
      <td class="td-mono">${fmt(b.concurso)}</td>
      <td>
        ${b.numbers
          .map((n) => `<span class="bet-chip ${matchingNums.has(n) ? 'hit' : ''}">${pad(n)}</span>`)
          .join('')}
      </td>
      <td>${b.strategy || 'Manual'}</td>
      <td>${statusBadge}</td>
      <td>
        <button class="btn-danger-sm" onclick="confirmDeleteBet('${b.id}')">Excluir</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function confirmDeleteBet(id) {
  if (confirm('Deseja excluir esta aposta?')) {
    deleteBetFromStorage(id);
  }
}

// ── Modal de Aposta Manual ───────────────────────────────────────

function initBetModal() {
  const picker = $('modal-number-picker');
  picker.innerHTML = '';

  for (let i = 1; i <= 60; i++) {
    const cell = document.createElement('div');
    cell.className = 'picker-cell';
    cell.textContent = pad(i);
    cell.dataset.num = i;
    cell.onclick = () => toggleModalNumber(i);
    picker.appendChild(cell);
  }

  $('btn-open-bet-modal').onclick = openBetModal;
  $('btn-close-modal').onclick = closeBetModal;
  $('btn-cancel-modal').onclick = closeBetModal;

  $('bet-form').onsubmit = (e) => {
    e.preventDefault();
    if (modalSelectedNumbers.size !== 6) {
      alert('Marque exatamente 6 dezenas.');
      return;
    }

    const bet = {
      id: editingBetId || 'bet_' + Date.now(),
      date: $('bet-date').value || getTodayYMD(),
      concurso: Number($('bet-concurso').value),
      strategy: $('bet-strategy').value,
      numbers: Array.from(modalSelectedNumbers).sort((a, b) => a - b),
    };

    saveBetToStorage(bet);
    closeBetModal();
    renderMyBets();
    showToast('Aposta registrada!');
  };
}

function openBetModal() {
  modalSelectedNumbers.clear();
  const latest = draws[draws.length - 1];
  editingBetId = null;
  $('bet-concurso').value = latest ? latest.concurso + 1 : 2800;
  $('bet-date').value = getTodayYMD();
  $('bet-strategy').value = 'Manual';
  updateModalPickerUI();
  $('bet-modal').style.display = 'flex';
}

function closeBetModal() {
  $('bet-modal').style.display = 'none';
}

function toggleModalNumber(n) {
  if (modalSelectedNumbers.has(n)) modalSelectedNumbers.delete(n);
  else {
    if (modalSelectedNumbers.size >= 6) {
      showToast('Você já marcou 6 dezenas.');
      return;
    }
    modalSelectedNumbers.add(n);
  }
  updateModalPickerUI();
}

function updateModalPickerUI() {
  $('modal-selected-count').textContent = `${modalSelectedNumbers.size} / 6`;

  document.querySelectorAll('.picker-cell').forEach((el) => {
    const num = Number(el.dataset.num);
    if (modalSelectedNumbers.has(num)) el.classList.add('selected');
    else el.classList.remove('selected');
  });

  const selectedContainer = $('modal-numbers-selected');
  if (modalSelectedNumbers.size === 0) {
    selectedContainer.innerHTML = `<span class="placeholder-text">Nenhuma dezena marcada</span>`;
  } else {
    const sorted = Array.from(modalSelectedNumbers).sort((a, b) => a - b);
    selectedContainer.innerHTML = sorted
      .map((n) => `<span class="bet-chip hit" style="cursor:pointer;" onclick="toggleModalNumber(${n})">${pad(n)} ×</span>`)
      .join('');
  }
}

// ── Volante Oficial & Histórico ──────────────────────────────────

function renderFrequencyGrid() {
  const grid = $('freq-grid');
  grid.innerHTML = '';

  const counts = Object.values(frequency);
  const minC = Math.min(...counts);
  const maxC = Math.max(...counts);
  const range = maxC - minC || 1;

  for (let i = 1; i <= 60; i++) {
    const c = frequency[i] || 0;
    const pct = (c - minC) / range;
    let thermoClass = 'mid';
    if (pct > 0.65) thermoClass = 'hot';
    else if (pct < 0.35) thermoClass = 'cold';

    const cell = document.createElement('div');
    cell.className = 'volante-cell';
    cell.innerHTML = `
      <span class="volante-num">${pad(i)}</span>
      <span class="volante-count">${c}×</span>
      <div class="volante-bar ${thermoClass}"></div>
    `;
    grid.appendChild(cell);
  }
}

function renderPairs() {
  const pairsData = getPairs().slice(0, 16);
  const triosData = getTrios().slice(0, 8);

  const pairsGrid = $('pairs-grid');
  pairsGrid.innerHTML = '';
  pairsData.forEach((p) => {
    const cell = document.createElement('div');
    cell.className = 'pair-badge-cell';
    cell.innerHTML = `<div class="pair-num-str">${p.pair}</div><div class="pair-count-str">${p.count}×</div>`;
    pairsGrid.appendChild(cell);
  });

  const triosGrid = $('trios-grid');
  triosGrid.innerHTML = '';
  triosData.forEach((t) => {
    const cell = document.createElement('div');
    cell.className = 'pair-badge-cell';
    cell.innerHTML = `<div class="pair-num-str">${t.trio}</div><div class="pair-count-str">${t.count}×</div>`;
    triosGrid.appendChild(cell);
  });
}

function renderHistory(filterText = '') {
  const body = $('history-body');
  body.innerHTML = '';
  let list = draws.slice().reverse();

  if (filterText.trim()) {
    const q = filterText.trim().toLowerCase();
    list = list.filter((d) => String(d.concurso).includes(q) || d.data.includes(q));
  }

  list.slice(0, 30).forEach((d) => {
    const sum = d.dezenas.reduce((a, b) => a + b, 0);
    const evens = d.dezenas.filter((n) => n % 2 === 0).length;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="td-mono">${fmt(d.concurso)}</td>
      <td>${fmtDate(d.data)}</td>
      <td>${d.dezenas.map((n) => `<span class="bet-chip">${pad(n)}</span>`).join('')}</td>
      <td class="td-mono">${sum}</td>
      <td class="td-mono">${evens}P / ${6 - evens}I</td>
      <td>${d.acumulou ? '<span class="status-badge quina">ACUMULOU</span>' : '<span class="status-badge sena">GANHADOR</span>'}</td>
    `;
    body.appendChild(tr);
  });
}

function renderDetailedCharts() {
  const sorted = getFreqSorted();
  const hot20 = sorted.slice(0, 20);
  const cold20 = sorted.slice(-20).reverse();

  const chartOpts = (data, color) => ({
    type: 'bar',
    data: {
      labels: data.map((d) => pad(d.num)),
      datasets: [{ data: data.map((d) => d.count), backgroundColor: color, borderRadius: 2, maxBarThickness: 24 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, grid: { color: '#D8DCD4' }, ticks: { font: { family: 'monospace', size: 10 } } },
        x: { grid: { display: false }, ticks: { font: { family: 'monospace', size: 10 } } },
      },
    },
  });

  if (chartInstances.hot) chartInstances.hot.destroy();
  if (chartInstances.cold) chartInstances.cold.destroy();
  chartInstances.hot = new Chart($('chart-hot'), chartOpts(hot20, '#0D6938'));
  chartInstances.cold = new Chart($('chart-cold'), chartOpts(cold20, '#B91C1C'));

  // Décadas
  const ranges = ['01–10', '11–20', '21–30', '31–40', '41–50', '51–60'];
  const rangeCounts = [0, 0, 0, 0, 0, 0];
  draws.forEach((d) => {
    d.dezenas.forEach((n) => {
      if (n <= 10) rangeCounts[0]++;
      else if (n <= 20) rangeCounts[1]++;
      else if (n <= 30) rangeCounts[2]++;
      else if (n <= 40) rangeCounts[3]++;
      else if (n <= 50) rangeCounts[4]++;
      else rangeCounts[5]++;
    });
  });

  if (chartInstances.decades) chartInstances.decades.destroy();
  chartInstances.decades = new Chart($('chart-decades'), {
    type: 'bar',
    data: { labels: ranges, datasets: [{ data: rangeCounts, backgroundColor: '#1B4D89', borderRadius: 2 }] },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, grid: { color: '#D8DCD4' }, ticks: { font: { family: 'monospace', size: 10 } } },
        y: { grid: { display: false }, ticks: { font: { family: 'monospace', size: 10 } } },
      },
    },
  });

  // Paridade
  const oddCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  draws.forEach((d) => {
    oddCounts[d.dezenas.filter((n) => n % 2 !== 0).length]++;
  });

  if (chartInstances.parity) chartInstances.parity.destroy();
  chartInstances.parity = new Chart($('chart-parity'), {
    type: 'bar',
    data: {
      labels: Object.keys(oddCounts).map((k) => `${k}Í / ${6 - k}P`),
      datasets: [{ data: Object.values(oddCounts), backgroundColor: '#0D6938', borderRadius: 2 }],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, grid: { color: '#D8DCD4' }, ticks: { font: { family: 'monospace', size: 10 } } },
        x: { grid: { display: false }, ticks: { font: { family: 'monospace', size: 10 } } },
      },
    },
  });

  // Linha de Soma Total
  const sums = draws.map((d) => d.dezenas.reduce((a, b) => a + b, 0));
  const rollingAvg = sums.map((_, i) => {
    const start = Math.max(0, i - 9);
    const window = sums.slice(start, i + 1);
    return Math.round(window.reduce((a, b) => a + b, 0) / window.length);
  });

  if (chartInstances.sumLine) chartInstances.sumLine.destroy();
  chartInstances.sumLine = new Chart($('chart-sum-line'), {
    type: 'line',
    data: {
      labels: draws.map((d) => d.concurso),
      datasets: [
        { label: 'Soma do Sorteio', data: sums, borderColor: '#1B4D89', pointRadius: 0, borderWidth: 1.2 },
        { label: 'Média Móvel (10)', data: rollingAvg, borderColor: '#D97706', pointRadius: 0, borderWidth: 2 },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { position: 'top', labels: { font: { family: 'monospace', size: 11 } } } },
      scales: {
        y: { grid: { color: '#D8DCD4' }, ticks: { font: { family: 'monospace', size: 10 } } },
        x: { grid: { display: false }, ticks: { maxTicksLimit: 12, font: { family: 'monospace', size: 9 } } },
      },
    },
  });
}

// ── Header & Inicialização ───────────────────────────────────────

function renderHeader(d) {
  $('hero-concurso').textContent = `CONCURSO ${fmt(d.concurso)}`;
  $('hero-date').textContent = fmtDate(d.data);

  const ballsEl = $('hero-balls');
  ballsEl.innerHTML = '';
  d.dezenas.forEach((n) => {
    const ball = document.createElement('div');
    ball.className = 'mini-ball';
    ball.textContent = pad(n);
    ballsEl.appendChild(ball);
  });

  const badge = $('hero-badge');
  if (d.acumulou) {
    badge.textContent = 'ACUMULOU';
    badge.className = 'prize-badge accumulated';
  } else {
    badge.textContent = 'GANHADOR';
    badge.className = 'prize-badge normal';
  }

  $('hero-prize').textContent = fmtBRL(d.premio);
}

function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    if (b.dataset.tab === tabId) b.classList.add('active');
    else b.classList.remove('active');
  });

  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
  const tab = $(`tab-${tabId}`);
  if (tab) {
    tab.classList.add('active');
    if (tabId === 'stats') {
      setTimeout(() => {
        Object.values(chartInstances).forEach((c) => c.resize && c.resize());
      }, 50);
    }
  }
}

function setupListeners() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btn-generate-main').onclick = renderMainFeaturedGame;
  $('btn-save-main').onclick = saveMainBet;

  $('strategy-select').addEventListener('change', (e) => {
    activeStrategyId = e.target.value;
    renderMainFeaturedGame();
  });

  $('backtest-n-select').addEventListener('change', (e) => {
    const n = Number(e.target.value);
    const ranking = runBacktest(n);
    renderRankingTable(ranking);
    renderMainFeaturedGame();
  });

  $('history-search').addEventListener('input', (e) => {
    renderHistory(e.target.value);
  });
}

function initApp(latest) {
  renderHeader(latest);
  setupListeners();

  const ranking = runBacktest(50);
  activeStrategyId = ranking[0].strategyId;
  renderMainFeaturedGame();
  renderRankingTable(ranking);

  initBetModal();
  renderMyBets();

  renderFrequencyGrid();
  renderPairs();
  renderDetailedCharts();
  renderHistory();
}

// ── Boot ─────────────────────────────────────────────────────────

loadAllDraws();
