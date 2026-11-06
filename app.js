/* ══════════════════════════════════════════════════════════════════
   DATA SENA — Motor de Decisão, Estatística Avançada & Backtest
   Mega-Sena Official Data API Engine (Interface Limpa & Direta)
   ══════════════════════════════════════════════════════════════════ */

const API_BASE = 'https://loteriascaixa-api.herokuapp.com/api/megasena';
const TOTAL_TO_LOAD = 300;
const LOOKBACK = 100;
const HALF_LIFE = 30; // a cada 30 sorteios, o peso cai pela metade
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
let currentBacktestId = 0;

// Caches de memoização por chave (concurso do último sorteio do contexto + tamanho do contexto)
const memoFreqCache = new Map();
const memoPairsCache = new Map();
const memoPercentilesCache = new Map();
const memoRecencyCache = new Map();

// ── Utilitários ──────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const fmt = (n) => (n != null ? Number(n).toLocaleString('pt-BR') : '—');

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function hexToRgba(color, alpha = 1) {
  if (!color) return `rgba(0, 0, 0, ${alpha})`;
  if (color.startsWith('rgb')) {
    return color.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`);
  }
  let c = color.replace('#', '').trim();
  if (c.length === 3) {
    c = c.split('').map((x) => x + x).join('');
  }
  const num = parseInt(c, 16);
  if (isNaN(num)) return color;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Combinatória simples C(n, k)
function comb(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  if (k > n / 2) k = n - k;
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (n - i + 1)) / i;
  }
  return Math.round(res);
}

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
    await initApp(latestNorm);
    $('app').classList.add('visible');
  } catch (err) {
    console.error(err);
    showError('Erro ao sincronizar com a Caixa: ' + err.message);
  }
}

// ── Estatísticas, Percentis e Memoização ─────────────────────────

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
  const lastConcurso = windowDraws.length > 0 ? windowDraws[windowDraws.length - 1].concurso : 0;
  const key = `${lastConcurso}_${windowDraws.length}`;
  if (memoFreqCache.has(key)) {
    return memoFreqCache.get(key);
  }

  const freq = {};
  for (let i = 1; i <= 60; i++) freq[i] = 0;
  windowDraws.forEach((d) => {
    d.dezenas.forEach((n) => {
      freq[n] = (freq[n] || 0) + 1;
    });
  });
  const result = Object.entries(freq)
    .map(([n, c]) => ({ num: Number(n), count: c }))
    .sort((a, b) => b.count - a.count);

  memoFreqCache.set(key, result);
  return result;
}

function getPairs(windowDraws = draws) {
  const lastConcurso = windowDraws.length > 0 ? windowDraws[windowDraws.length - 1].concurso : 0;
  const key = `${lastConcurso}_${windowDraws.length}`;
  if (memoPairsCache.has(key)) {
    return memoPairsCache.get(key);
  }

  const pairs = {};
  windowDraws.forEach((d) => {
    const nums = d.dezenas.slice().sort((a, b) => a - b);
    for (let i = 0; i < nums.length; i++) {
      for (let j = i + 1; j < nums.length; j++) {
        const pKey = `${pad(nums[i])}-${pad(nums[j])}`;
        pairs[pKey] = (pairs[pKey] || 0) + 1;
      }
    }
  });
  const result = Object.entries(pairs)
    .map(([k, c]) => ({ pair: k, count: c }))
    .sort((a, b) => b.count - a.count);

  memoPairsCache.set(key, result);
  return result;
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
  const lastConcurso = windowDraws.length > 0 ? windowDraws[windowDraws.length - 1].concurso : 0;
  const key = `${lastConcurso}_${windowDraws.length}`;
  if (memoPercentilesCache.has(key)) {
    return memoPercentilesCache.get(key);
  }

  if (!windowDraws.length) return { p20: 155, p80: 215, median: 183 };
  const sums = windowDraws.map((d) => d.dezenas.reduce((a, b) => a + b, 0)).sort((a, b) => a - b);
  const p20Idx = Math.floor(sums.length * 0.20);
  const p80Idx = Math.floor(sums.length * 0.80);
  const medIdx = Math.floor(sums.length * 0.50);

  const result = {
    p20: sums[p20Idx] || 155,
    p80: sums[p80Idx] || 215,
    median: sums[medIdx] || 183,
  };

  memoPercentilesCache.set(key, result);
  return result;
}

// ── Embaralhamento Fisher-Yates (Sem viés estatístico) ────────────

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = a[i];
    a[i] = a[j];
    a[j] = temp;
  }
  return a;
}

function pickRandom(arr, n) {
  return shuffle(arr).slice(0, n);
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

// ── 6 Geradores Estatísticos Puros + Baseline Aleatório Puro ──────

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
    const shuffledPairs = shuffle(topPairs);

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

// Baseline: 6 dezenas aleatórias de 1 a 60 sem nenhuma restrição estatística
function gerarAleatorioPuro() {
  const pool = Array.from({ length: 60 }, (_, i) => i + 1);
  return pickRandom(pool, 6).sort((a, b) => a - b);
}

// Amostragem ponderada de dezenas distintas (sem reposição)
function sampleWeightedWithoutReplacement(weights, count = 6) {
  const items = [];
  for (let n = 1; n <= 60; n++) {
    items.push({ num: n, weight: weights[n] });
  }

  const selected = [];
  for (let step = 0; step < count; step++) {
    let sumW = 0;
    for (let i = 0; i < items.length; i++) sumW += items[i].weight;

    let r = Math.random() * sumW;
    let chosenIdx = 0;
    for (let i = 0; i < items.length; i++) {
      r -= items[i].weight;
      if (r <= 0 || i === items.length - 1) {
        chosenIdx = i;
        break;
      }
    }
    selected.push(items[chosenIdx].num);
    items.splice(chosenIdx, 1);
  }
  return selected;
}

// Calcula score por recência e probabilidades da estratégia "Foco no recente"
function getRecencyProbabilities(ctxDraws = draws) {
  const lastConcurso = ctxDraws.length > 0 ? ctxDraws[ctxDraws.length - 1].concurso : 0;
  const key = `${lastConcurso}_${ctxDraws.length}`;
  if (memoRecencyCache.has(key)) {
    return memoRecencyCache.get(key);
  }

  const scores = new Array(61).fill(0);
  const lastIdx = ctxDraws.length - 1;

  for (let i = 0; i < ctxDraws.length; i++) {
    const age = lastIdx - i;
    const weight = Math.pow(0.5, age / HALF_LIFE);
    const d = ctxDraws[i];
    if (d && d.dezenas) {
      for (let j = 0; j < d.dezenas.length; j++) {
        const n = d.dezenas[j];
        if (n >= 1 && n <= 60) {
          scores[n] += weight;
        }
      }
    }
  }

  let sumScores = 0;
  for (let n = 1; n <= 60; n++) {
    sumScores += scores[n];
  }

  // A mistura de 50% com o uniforme evita overfitting e garante que nenhuma dezena tenha probabilidade zero.
  const prob = new Array(61).fill(0);
  for (let n = 1; n <= 60; n++) {
    const recRatio = sumScores > 0 ? scores[n] / sumScores : 1 / 60;
    prob[n] = 0.5 * (1 / 60) + 0.5 * recRatio;
  }

  const result = { prob, scores };
  memoRecencyCache.set(key, result);
  return result;
}

function gerarFocoRecente(ctxDraws = draws) {
  const { p20, p80 } = getSumPercentiles(ctxDraws);
  const { prob } = getRecencyProbabilities(ctxDraws);

  for (let t = 0; t < 300; t++) {
    const candidate = sampleWeightedWithoutReplacement(prob, 6);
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
  // Valor de fallback técnico de segurança para evitar falha; nunca recomendação de jogo
  return [4, 12, 23, 37, 46, 55];
}

// ── Lista de Estratégias Disponíveis para o Usuário ───────────────

const strategies = [
  {
    id: 'balanceado',
    title: 'Balanceado Estatístico',
    emoji: '⚖️',
    desc: 'Combina dezenas de alta e baixa frequência com paridade equilibrada e soma entre P20 e P80 dos sorteios recentes.',
    gen: gerarBalanceadoEstatistico,
  },
  {
    id: 'recente',
    title: 'Foco no recente',
    emoji: '🕒',
    desc: 'Sorteia dando mais peso às dezenas dos concursos mais recentes (meia-vida de 30 concursos), misturado a 50% de sorteio uniforme. É uma forma de jogo, não uma vantagem estatística.',
    gen: gerarFocoRecente,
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

// ── Motor de Backtest Walk-Forward Assíncrono ────────────────────

async function runBacktest(windowN = 50) {
  const cacheKey = `backtest_${windowN}`;
  if (backtestCache[cacheKey]) return backtestCache[cacheKey];

  if (!draws || draws.length === 0) return { ranking: [], adjustedWarning: null };

  const thisRunId = ++currentBacktestId;

  // Contexto mínimo de 50 sorteios anteriores para cada sorteio de teste
  const MIN_CONTEXT = 50;
  let targetStartIdx = draws.length - windowN;
  let adjustedWarning = null;

  if (targetStartIdx < MIN_CONTEXT) {
    targetStartIdx = MIN_CONTEXT;
    const effectiveN = Math.max(0, draws.length - MIN_CONTEXT);
    adjustedWarning = `Janela ajustada para ${effectiveN} jogos por falta de histórico anterior`;
  }

  const testIndices = [];
  for (let i = targetStartIdx; i < draws.length; i++) {
    testIndices.push(i);
  }

  const effectiveN = testIndices.length;
  if (effectiveN === 0) return { ranking: [], adjustedWarning: null };

  const SIMULATIONS = 30;
  const totalSims = effectiveN * SIMULATIONS;

  // Candidatos para o backtest: 6 estratégias + baseline "Aleatório puro"
  const candidates = [
    ...strategies.map((s) => ({
      strategyId: s.id,
      title: s.title,
      emoji: s.emoji,
      desc: s.desc,
      gen: s.gen,
      isBaseline: false,
      totalHits: 0,
      hit3Plus: 0,
    })),
    {
      strategyId: 'aleatorio_puro',
      title: 'Aleatório puro',
      emoji: '🎲',
      desc: 'Sorteio aleatório uniforme sem restrições estatísticas (referência do acaso).',
      gen: () => gerarAleatorioPuro(),
      isBaseline: true,
      totalHits: 0,
      hit3Plus: 0,
    },
  ];

  const tbody = $('ranking-table-body');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 18px; font-family: var(--font-mono); color: var(--c-tinta-muted);">Calculando backtest… 0%</td></tr>`;
  }

  // Executa o walk-forward iterativo em blocos assíncronos
  for (let tIdx = 0; tIdx < testIndices.length; tIdx++) {
    if (thisRunId !== currentBacktestId) return null; // Aborta caso usuário selecione outra janela

    const idxT = testIndices[tIdx];
    const actualSet = new Set(draws[idxT].dezenas);

    // O gerador SÓ recebe sorteios estritamente ANTERIORES a T (sem vazamento)
    const ctxStart = Math.max(0, idxT - LOOKBACK);
    const ctxDraws = draws.slice(ctxStart, idxT);

    for (const cand of candidates) {
      for (let sim = 0; sim < SIMULATIONS; sim++) {
        const generated = cand.gen(ctxDraws);
        let hits = 0;
        for (let i = 0; i < generated.length; i++) {
          if (actualSet.has(generated[i])) hits++;
        }
        cand.totalHits += hits;
        if (hits >= 3) cand.hit3Plus++;
      }
    }

    // Cede o controle da thread periodicamente para manter a interface responsiva
    if (tIdx % 2 === 0 || tIdx === testIndices.length - 1) {
      const pct = Math.round(((tIdx + 1) / testIndices.length) * 100);
      if (tbody && thisRunId === currentBacktestId) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 18px; font-family: var(--font-mono); color: var(--c-tinta-muted);">Calculando backtest… ${pct}%</td></tr>`;
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  if (thisRunId !== currentBacktestId) return null;

  // Erro padrão teórico para acertos de 6 dezenas na Mega-Sena: se = 0.703 / sqrt(totalSims)
  const se = 0.703 / Math.sqrt(totalSims);

  const ranking = candidates.map((cand) => {
    const avgHitsVal = cand.totalHits / totalSims;
    const avgHits = avgHitsVal.toFixed(2);
    const hitRate3Pct = ((cand.hit3Plus / totalSims) * 100).toFixed(2);
    const diffVsChance = avgHitsVal - 0.60;
    const noiseFlag = Math.abs(diffVsChance) < 2 * se;

    return {
      strategyId: cand.strategyId,
      title: cand.title,
      emoji: cand.emoji,
      desc: cand.desc,
      isBaseline: cand.isBaseline,
      avgHits,
      hitRate3Pct,
      diffVsChance,
      noiseFlag,
    };
  });

  // Ordenar por avgHits apenas para exibição
  ranking.sort((a, b) => Number(b.avgHits) - Number(a.avgHits));
  ranking.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const result = { ranking, adjustedWarning };
  backtestCache[cacheKey] = result;
  return result;
}

// ── Renderização do Gerador Principal Focado ─────────────────────

function renderMainFeaturedGame(ranking = null) {
  const strategy = strategies.find((s) => s.id === activeStrategyId) || strategies[0];

  // Recupera dados do backtest se disponíveis no parâmetro ou cache
  let rankInfo = null;
  if (ranking && Array.isArray(ranking)) {
    rankInfo = ranking.find((r) => r.strategyId === strategy.id);
  } else {
    const windowSelect = $('backtest-n-select');
    const currentWindowN = windowSelect ? Number(windowSelect.value) : 50;
    const cached = backtestCache[`backtest_${currentWindowN}`];
    if (cached && cached.ranking) {
      rankInfo = cached.ranking.find((r) => r.strategyId === strategy.id);
    }
  }

  // Sem dado de backtest, exibe "—" (sem números inventados)
  const avgHitsStr = rankInfo ? rankInfo.avgHits : '—';

  // Atualiza tags e explicações
  if ($('main-strategy-tag')) {
    $('main-strategy-tag').textContent = `ESTRATÉGIA SELECIONADA · BACKTEST: ${avgHitsStr} ACERTOS (ACASO: 0,60)`;
  }
  if ($('strategy-explanation')) {
    $('strategy-explanation').textContent = strategy.desc;
  }
  if ($('strategy-select')) {
    $('strategy-select').value = strategy.id;
  }

  // Gera as 6 dezenas da estratégia ativa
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
  if ($('bet-avg-hits-val')) {
    $('bet-avg-hits-val').textContent = avgHitsStr !== '—' ? `${avgHitsStr} acertos/jogo` : '—';
  }

  // Linha informativa para 'recente'
  const extraNoteEl = $('featured-extra-note');
  if (extraNoteEl) {
    if (strategy.id === 'recente') {
      const { scores } = getRecencyProbabilities(draws);
      // As 3 dezenas do jogo com maior peso recente
      const top3 = currentFeaturedNumbers
        .slice()
        .sort((a, b) => (scores[b] || 0) - (scores[a] || 0))
        .slice(0, 3)
        .sort((a, b) => a - b);
      extraNoteEl.textContent = `Mais pesadas no recente: ${top3.map(pad).join(', ')}`;
      extraNoteEl.style.display = 'block';
    } else {
      extraNoteEl.textContent = '';
      extraNoteEl.style.display = 'none';
    }
  }
}

function renderRankingTable(result) {
  const tbody = $('ranking-table-body');
  if (!tbody || !result) return;

  const ranking = result.ranking || [];
  const warningEl = $('backtest-adjusted-warning');
  if (warningEl) {
    if (result.adjustedWarning) {
      warningEl.textContent = result.adjustedWarning;
      warningEl.style.display = 'block';
    } else {
      warningEl.textContent = '';
      warningEl.style.display = 'none';
    }
  }

  tbody.innerHTML = '';

  ranking.forEach((r) => {
    const tr = document.createElement('tr');
    const sign = r.diffVsChance >= 0 ? '+' : '';
    const diffFormatted = `${sign}${r.diffVsChance.toFixed(2).replace('.', ',')}`;
    const noiseBadge = r.noiseFlag
      ? ` <span class="status-badge pending">RUÍDO</span>`
      : '';

    const actionCell = r.isBaseline
      ? `<span style="color:var(--c-tinta-muted); font-size:12px;">—</span>`
      : `<button class="btn-primary btn-sm" onclick="selectStrategyDirectly('${r.strategyId}')">USAR</button>`;

    tr.innerHTML = `
      <td class="td-mono" style="font-size:13px;">#${pad(r.rank)}</td>
      <td><strong>${r.emoji} ${r.title}</strong></td>
      <td class="td-mono" style="font-size:13px;">${r.avgHits}</td>
      <td><span class="td-mono">${diffFormatted}</span>${noiseBadge}</td>
      <td class="td-mono">${r.hitRate3Pct}%</td>
      <td>${actionCell}</td>
    `;
    tbody.appendChild(tr);
  });
}

function selectStrategyDirectly(stratId) {
  if (stratId === 'aleatorio_puro') return; // Linha de baseline existe apenas para comparação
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
    if (!data) return [];
    const bets = JSON.parse(data);
    if (!Array.isArray(bets)) return [];

    // Migração: remover apostas de exemplo anteriores com acertos fictícios
    const filteredBets = bets.filter((b) => b && b.id !== 'bet_sample_1' && b.id !== 'bet_sample_2');
    if (filteredBets.length !== bets.length) {
      localStorage.setItem(STORAGE_BETS_KEY, JSON.stringify(filteredBets));
    }
    return filteredBets;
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

function applyChartDefaults() {
  if (typeof Chart === 'undefined') return;
  const fontMono = cssVar('--font-mono') || 'monospace';
  const colorMuted = cssVar('--c-tinta-muted');
  const colorTinta = cssVar('--c-tinta');
  const colorCard = cssVar('--c-card');

  Chart.defaults.font.family = fontMono;
  Chart.defaults.font.size = 10;
  Chart.defaults.color = colorMuted;
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.responsive = true;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = colorTinta;
  Chart.defaults.plugins.tooltip.titleColor = colorCard;
  Chart.defaults.plugins.tooltip.bodyColor = colorCard;
  Chart.defaults.plugins.tooltip.cornerRadius = 2;
  Chart.defaults.plugins.tooltip.padding = 6;
}

function renderDetailedCharts() {
  const detailsEl = $('detailed-stats-details');
  if (detailsEl && !detailsEl.open) return;
  if (!draws || draws.length === 0) return;
  if (typeof Chart === 'undefined') return;

  applyChartDefaults();

  const colorLoterias = cssVar('--c-loterias');
  const colorCaneta = cssVar('--c-caneta');
  const colorBorda = cssVar('--c-borda');
  const colorTintaMuted = cssVar('--c-tinta-muted');
  const fontMono = cssVar('--font-mono') || 'monospace';

  // Destrói instâncias anteriores antes de recriar
  if (chartInstances.freq) { chartInstances.freq.destroy(); delete chartInstances.freq; }
  if (chartInstances.decades) { chartInstances.decades.destroy(); delete chartInstances.decades; }
  if (chartInstances.parity) { chartInstances.parity.destroy(); delete chartInstances.parity; }
  if (chartInstances.sumLine) { chartInstances.sumLine.destroy(); delete chartInstances.sumLine; }

  const totalSorteios = draws.length;

  // ── GRÁFICO 1: "ALGUMA DEZENA FOGE DO ACASO?" (id chart-freq) ──
  const freqCanvas = $('chart-freq');
  if (freqCanvas) {
    const expected = (totalSorteios * 6) / 60;
    const sigma = Math.sqrt(totalSorteios * 0.1 * 0.9);
    const upper2Sigma = expected + 2 * sigma;
    const lower2Sigma = expected - 2 * sigma;

    const numCounts = new Array(61).fill(0);
    draws.forEach((d) => {
      d.dezenas.forEach((n) => {
        numCounts[n]++;
      });
    });

    const labels = [];
    const dataValues = [];
    const barColors = [];
    let outsideCount = 0;

    for (let i = 1; i <= 60; i++) {
      labels.push(pad(i));
      const cnt = numCounts[i];
      dataValues.push(cnt);
      if (cnt > upper2Sigma) {
        barColors.push(colorLoterias);
        outsideCount++;
      } else if (cnt < lower2Sigma) {
        barColors.push(colorCaneta);
        outsideCount++;
      } else {
        barColors.push(colorBorda);
      }
    }

    chartInstances.freq = new Chart(freqCanvas, {
      data: {
        labels,
        datasets: [
          {
            type: 'line',
            label: 'Esperado pelo acaso',
            data: new Array(60).fill(expected),
            borderColor: colorTintaMuted,
            borderDash: [4, 4],
            borderWidth: 1.5,
            pointRadius: 0,
          },
          {
            type: 'bar',
            label: 'Frequência observada',
            data: dataValues,
            backgroundColor: barColors,
            borderRadius: 2,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 20, font: { family: fontMono, size: 9 } },
          },
          y: {
            beginAtZero: true,
            grid: { color: colorBorda },
            ticks: { font: { family: fontMono, size: 10 } },
          },
        },
      },
    });

    if ($('chart-freq-reading')) {
      $('chart-freq-reading').textContent = `${outsideCount} de 60 dezenas ficam fora de ±2σ. Pelo acaso, esperam-se cerca de 3.`;
    }
  }

  // ── GRÁFICO 2: "OS NÚMEROS SE ESPALHAM PELO VOLANTE?" (id chart-decades) ──
  const decadesCanvas = $('chart-decades');
  if (decadesCanvas) {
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

    const expectedDecade = totalSorteios;

    chartInstances.decades = new Chart(decadesCanvas, {
      type: 'bar',
      data: {
        labels: ranges,
        datasets: [
          {
            type: 'line',
            label: 'Esperado pelo acaso',
            data: new Array(6).fill(expectedDecade),
            borderColor: colorTintaMuted,
            borderDash: [4, 4],
            borderWidth: 1.5,
            pointRadius: 0,
          },
          {
            type: 'bar',
            label: 'Ocorrências na faixa',
            data: rangeCounts,
            backgroundColor: colorBorda,
            borderRadius: 2,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: colorBorda },
            ticks: { font: { family: fontMono, size: 10 } },
          },
          y: {
            grid: { display: false },
            ticks: { font: { family: fontMono, size: 10 } },
          },
        },
      },
    });

    let maxDiffPct = 0;
    rangeCounts.forEach((c) => {
      const diffPct = Math.abs((c - expectedDecade) / expectedDecade) * 100;
      if (diffPct > maxDiffPct) maxDiffPct = diffPct;
    });

    if ($('chart-decades-reading')) {
      const reading = maxDiffPct < 10
        ? 'Nenhuma faixa foge muito do esperado.'
        : `Maior diferença em relação ao esperado: ${maxDiffPct.toFixed(1).replace('.', ',')}%.`;
      $('chart-decades-reading').textContent = reading;
    }
  }

  // ── GRÁFICO 3: "QUAL COMBINAÇÃO PAR/ÍMPAR É MAIS COMUM?" (id chart-parity) ──
  const parityCanvas = $('chart-parity');
  if (parityCanvas) {
    const pairCounts = [0, 0, 0, 0, 0, 0, 0];
    draws.forEach((d) => {
      const evens = d.dezenas.filter((n) => n % 2 === 0).length;
      pairCounts[evens]++;
    });

    const labelsParity = ['0P / 6Í', '1P / 5Í', '2P / 4Í', '3P / 3Í', '4P / 2Í', '5P / 1Í', '6P / 0Í'];
    const observedPct = pairCounts.map((c) => (c / totalSorteios) * 100);

    const totalComb = comb(60, 6);
    const theoreticalPct = [];
    for (let k = 0; k <= 6; k++) {
      const p = (comb(30, k) * comb(30, 6 - k)) / totalComb;
      theoreticalPct.push(p * 100);
    }

    const maxObsVal = Math.max(...observedPct);
    const parityColors = observedPct.map((val) => (val === maxObsVal ? colorLoterias : colorBorda));

    chartInstances.parity = new Chart(parityCanvas, {
      data: {
        labels: labelsParity,
        datasets: [
          {
            type: 'line',
            label: 'Esperado teórico (%)',
            data: theoreticalPct.map((p) => Number(p.toFixed(2))),
            borderColor: colorTintaMuted,
            borderDash: [4, 4],
            borderWidth: 1.5,
            pointRadius: 3,
            pointBackgroundColor: colorTintaMuted,
          },
          {
            type: 'bar',
            label: 'Observado nos sorteios (%)',
            data: observedPct.map((p) => Number(p.toFixed(2))),
            backgroundColor: parityColors,
            borderRadius: 2,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { family: fontMono, size: 10 } },
          },
          y: {
            beginAtZero: true,
            grid: { color: colorBorda },
            ticks: { font: { family: fontMono, size: 10 }, callback: (v) => `${v}%` },
          },
        },
      },
    });

    if ($('chart-parity-reading')) {
      const obs3 = observedPct[3].toFixed(1).replace('.', ',');
      const exp3 = theoreticalPct[3].toFixed(1).replace('.', ',');
      $('chart-parity-reading').textContent = `3 pares e 3 ímpares é a mais comum (${obs3}% vs ${exp3}% esperado).`;
    }
  }

  // ── GRÁFICO 4: "ONDE COSTUMA CAIR A SOMA?" (id chart-sum-line) ──
  const sumCanvas = $('chart-sum-line');
  if (sumCanvas) {
    const sums = draws.map((d) => d.dezenas.reduce((a, b) => a + b, 0));
    const { p20, p80 } = getSumPercentiles(draws);

    const rollingAvg = sums.map((_, i) => {
      const start = Math.max(0, i - 9);
      const window = sums.slice(start, i + 1);
      return Math.round(window.reduce((a, b) => a + b, 0) / window.length);
    });

    const meanSum = Math.round(sums.reduce((a, b) => a + b, 0) / sums.length);
    const bgShaded = hexToRgba(colorLoterias, 0.12);

    chartInstances.sumLine = new Chart(sumCanvas, {
      type: 'line',
      data: {
        labels: draws.map((d) => d.concurso),
        datasets: [
          {
            label: 'Soma do concurso',
            data: sums,
            borderColor: colorBorda,
            borderWidth: 1,
            pointRadius: 0,
            fill: false,
          },
          {
            label: '',
            data: new Array(draws.length).fill(p80),
            borderColor: 'transparent',
            pointRadius: 0,
            fill: false,
          },
          {
            label: 'Faixa P20–P80',
            data: new Array(draws.length).fill(p20),
            borderColor: 'transparent',
            pointRadius: 0,
            fill: '-1',
            backgroundColor: bgShaded,
          },
          {
            label: 'Média Móvel (10)',
            data: rollingAvg,
            borderColor: colorCaneta,
            borderWidth: 2,
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: true,
            position: 'top',
            labels: {
              filter: (item) => item.text !== '',
              font: { family: fontMono, size: 10 },
              color: colorTintaMuted,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 12, font: { family: fontMono, size: 9 } },
          },
          y: {
            grid: { color: colorBorda },
            ticks: { font: { family: fontMono, size: 10 } },
          },
        },
      },
    });

    if ($('chart-sum-line-reading')) {
      $('chart-sum-line-reading').textContent = `60% das somas caem entre P20 e P80 (${p20} a ${p80}). Média: ${meanSum}.`;
    }
  }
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
      const detailsEl = $('detailed-stats-details');
      if (detailsEl && detailsEl.open) {
        setTimeout(() => renderDetailedCharts(), 20);
      }
    }
  }
}

function setupListeners() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btn-generate-main').onclick = () => renderMainFeaturedGame();
  $('btn-save-main').onclick = saveMainBet;

  $('strategy-select').addEventListener('change', (e) => {
    activeStrategyId = e.target.value;
    renderMainFeaturedGame();
  });

  $('backtest-n-select').addEventListener('change', async (e) => {
    const n = Number(e.target.value);
    const result = await runBacktest(n);
    if (result) {
      renderRankingTable(result);
      renderMainFeaturedGame(result.ranking);
    }
  });

  $('history-search').addEventListener('input', (e) => {
    renderHistory(e.target.value);
  });

  const detailsEl = $('detailed-stats-details');
  if (detailsEl) {
    detailsEl.addEventListener('toggle', () => {
      if (detailsEl.open) {
        setTimeout(() => renderDetailedCharts(), 20);
      }
    });
  }
}

async function initApp(latest) {
  renderHeader(latest);
  setupListeners();

  // Padrão fixo 'balanceado', sem escolher ranking[0]
  activeStrategyId = 'balanceado';
  renderMainFeaturedGame(null);

  initBetModal();
  renderMyBets();

  renderFrequencyGrid();
  renderPairs();
  renderDetailedCharts();
  renderHistory();

  // Executa o backtest assíncrono para a janela padrão (50)
  const result = await runBacktest(50);
  if (result) {
    renderRankingTable(result);
    renderMainFeaturedGame(result.ranking);
  }
}

// ── Boot ─────────────────────────────────────────────────────────

loadAllDraws();
