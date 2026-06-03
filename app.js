/* ══════════════════════════════════════════
   DATA SENA — Core Engine
   Fetch, compute, render
   ══════════════════════════════════════════ */

const API_BASE = 'https://loteriascaixa-api.herokuapp.com/api/megasena';
const TOTAL_TO_LOAD = 200;
const BATCH_SIZE = 20;

let draws = [];
let frequency = {};
let chartInstances = {};

// ── Helpers ──────────────────────────────

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const fmt = (n) => n.toLocaleString('pt-BR');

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

// ── Loading UI ───────────────────────────

function setProgress(pct, msg) {
  $('progress-bar').style.width = pct + '%';
  $('loading-status').textContent = msg;
}

function hideLoading() {
  $('loading-status').classList.add('hidden');
  $('progress-bar').style.width = '100%';
  setTimeout(() => {
    $('progress-container').style.opacity = '0';
  }, 400);
}

function showError(msg) {
  $('error-text').textContent = msg;
  $('error-message').style.display = 'block';
  $('loading-status').classList.add('hidden');
  $('progress-container').style.display = 'none';
}

// ── Data Fetching ────────────────────────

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

  const dezenas = (d.dezenas || d.listaDezenas || []).map(Number);
  const concurso = d.concurso || d.numero;
  const data = d.data || d.dataApuracao || '';
  const acumulou = d.acumulou != null ? d.acumulou : d.acumulado === true;

  // Prize: try multiple field names
  let premio = 0;
  if (d.valorEstimadoProximoConcurso) premio = d.valorEstimadoProximoConcurso;
  else if (d.valorAcumuladoProximoConcurso) premio = d.valorAcumuladoProximoConcurso;
  else if (d.premiacoes && d.premiacoes[0]) premio = d.premiacoes[0].valorPremio;
  else if (d.valorArrecadado) premio = d.valorArrecadado;

  let premioSena = 0;
  if (d.premiacoes) {
    const sena = d.premiacoes.find(
      (p) => p.descricao && p.descricao.toLowerCase().includes('sena')
    );
    if (sena) premioSena = sena.valorPremio || 0;
  }

  return { concurso, data, dezenas, acumulou, premio, premioSena };
}

async function loadAllDraws() {
  try {
    setProgress(2, 'Buscando último concurso…');
    const latest = await fetchLatest();
    const latestNorm = normalizeDraw(latest);

    if (!latestNorm || !latestNorm.concurso) {
      throw new Error('Dados do último concurso inválidos');
    }

    const latestNum = latestNorm.concurso;
    const startNum = Math.max(1, latestNum - TOTAL_TO_LOAD + 1);
    const numbers = [];
    for (let i = startNum; i <= latestNum; i++) numbers.push(i);

    // We already have the latest
    const drawMap = {};
    drawMap[latestNum] = latestNorm;
    const toFetch = numbers.filter((n) => n !== latestNum);

    let loaded = 1;

    // Batch fetch in parallel groups of BATCH_SIZE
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
      setProgress(pct, `Carregando sorteio ${loaded} de ${numbers.length}…`);
    }

    // Sort by concurso ascending
    draws = numbers
      .map((n) => drawMap[n])
      .filter(Boolean)
      .sort((a, b) => a.concurso - b.concurso);

    if (draws.length === 0) throw new Error('Nenhum sorteio carregado');

    hideLoading();
    computeStats();
    renderAll(latestNorm);
    $('app').classList.add('visible');
  } catch (err) {
    console.error(err);
    showError(
      'Não foi possível carregar os dados da Mega Sena. Verifique sua conexão e tente novamente. Erro: ' +
        err.message
    );
  }
}

// ── Stats Computation ────────────────────

function computeStats() {
  frequency = {};
  for (let i = 1; i <= 60; i++) frequency[i] = 0;

  draws.forEach((d) => {
    d.dezenas.forEach((n) => {
      frequency[n] = (frequency[n] || 0) + 1;
    });
  });
}

function getFreqSorted() {
  return Object.entries(frequency)
    .map(([n, c]) => ({ num: Number(n), count: c }))
    .sort((a, b) => b.count - a.count);
}

function getPairs() {
  const pairs = {};
  draws.forEach((d) => {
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

function getTrios() {
  const trios = {};
  draws.forEach((d) => {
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

function getAvgSum() {
  const sums = draws.map((d) => d.dezenas.reduce((a, b) => a + b, 0));
  return Math.round(sums.reduce((a, b) => a + b, 0) / sums.length);
}

function getAccumRate() {
  const acc = draws.filter((d) => d.acumulou).length;
  return ((acc / draws.length) * 100).toFixed(1);
}

// ── Render Everything ────────────────────

function renderAll(latest) {
  renderHero(latest);
  renderKPIs();
  renderFrequencyGrid();
  renderFrequencyCharts();
  renderDecadesCharts();
  renderPairs();
  renderGenerator();
  renderHistory();
  renderInsights();
  setupTabs();
}

// ── Hero ─────────────────────────────────

function renderHero(d) {
  $('hero-concurso').textContent = `Concurso ${fmt(d.concurso)}`;
  $('hero-date').textContent = fmtDate(d.data);

  const ballsEl = $('hero-balls');
  ballsEl.innerHTML = '';
  d.dezenas.forEach((n) => {
    const ball = document.createElement('div');
    ball.className = 'hero-ball';
    ball.textContent = pad(n);
    ballsEl.appendChild(ball);
  });

  const badge = $('hero-badge');
  if (d.acumulou) {
    badge.textContent = 'Acumulou';
    badge.className = 'hero-badge accumulated';
  } else {
    badge.textContent = 'Houve ganhador';
    badge.className = 'hero-badge normal';
  }

  $('hero-prize').textContent = fmtBRL(d.premio);
}

// ── KPIs ─────────────────────────────────

function renderKPIs() {
  const sorted = getFreqSorted();

  $('kpi-total').textContent = fmt(draws.length);

  $('kpi-hot').textContent = pad(sorted[0].num);
  $('kpi-hot').style.color = 'var(--green)';

  $('kpi-cold').textContent = pad(sorted[sorted.length - 1].num);
  $('kpi-cold').style.color = 'var(--red)';

  $('kpi-avg-sum').textContent = fmt(getAvgSum());
  $('kpi-accum').textContent = getAccumRate() + '%';
  $('kpi-range').textContent = `${fmt(draws[0].concurso)} – ${fmt(draws[draws.length - 1].concurso)}`;
}

// ── Frequency Grid ───────────────────────

function renderFrequencyGrid() {
  const grid = $('freq-grid');
  grid.innerHTML = '';

  const counts = Object.values(frequency);
  const minC = Math.min(...counts);
  const maxC = Math.max(...counts);
  const range = maxC - minC || 1;

  for (let i = 1; i <= 60; i++) {
    const c = frequency[i];
    const pct = (c - minC) / range;

    // Color: pct=1 → hottest (green) · pct=0 → coldest (red)
    let color;
    if (pct > 0.65) color = 'var(--green)';
    else if (pct < 0.35) color = 'var(--red)';
    else color = 'var(--gray)';

    const cell = document.createElement('div');
    cell.className = 'freq-cell';
    cell.innerHTML = `
      <span class="freq-number" style="color:${color}">${pad(i)}</span>
      <span class="freq-count">${c}×</span>
      <div class="freq-bar" style="background:${color}; width:${Math.max(10, pct * 100)}%"></div>
    `;
    grid.appendChild(cell);
  }
}

// ── Frequency Charts ─────────────────────

function renderFrequencyCharts() {
  const sorted = getFreqSorted();
  const hot20 = sorted.slice(0, 20);
  const cold20 = sorted.slice(-20).reverse();

  const chartOpts = (data, color) => ({
    type: 'bar',
    data: {
      labels: data.map((d) => pad(d.num)),
      datasets: [
        {
          data: data.map((d) => d.count),
          backgroundColor: color + '33',
          borderColor: color,
          borderWidth: 1.5,
          borderRadius: 4,
          maxBarThickness: 32,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          grid: { color: '#F0F0F0' },
          ticks: { font: { family: "'SF Mono', monospace", size: 11 } },
        },
        x: {
          grid: { display: false },
          ticks: { font: { family: "'SF Mono', monospace", size: 11 } },
        },
      },
    },
  });

  if (chartInstances.hot) chartInstances.hot.destroy();
  if (chartInstances.cold) chartInstances.cold.destroy();

  chartInstances.hot = new Chart($('chart-hot'), chartOpts(hot20, '#34C759'));
  chartInstances.cold = new Chart($('chart-cold'), chartOpts(cold20, '#FF3B30'));
}

// ── Decades Charts ───────────────────────

function renderDecadesCharts() {
  // Distribution by range
  const ranges = ['01–09', '10–19', '20–29', '30–39', '40–49', '50–60'];
  const rangeCounts = [0, 0, 0, 0, 0, 0];

  draws.forEach((d) => {
    d.dezenas.forEach((n) => {
      if (n <= 9) rangeCounts[0]++;
      else if (n <= 19) rangeCounts[1]++;
      else if (n <= 29) rangeCounts[2]++;
      else if (n <= 39) rangeCounts[3]++;
      else if (n <= 49) rangeCounts[4]++;
      else rangeCounts[5]++;
    });
  });

  if (chartInstances.decades) chartInstances.decades.destroy();
  chartInstances.decades = new Chart($('chart-decades'), {
    type: 'bar',
    data: {
      labels: ranges,
      datasets: [
        {
          label: 'Frequência',
          data: rangeCounts,
          backgroundColor: '#0071E333',
          borderColor: '#0071E3',
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: '#F0F0F0' },
          ticks: { font: { family: "'SF Mono', monospace", size: 11 } },
        },
        y: {
          grid: { display: false },
          ticks: { font: { family: "'SF Mono', monospace", size: 12 } },
        },
      },
    },
  });

  // Parity chart
  const oddCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  draws.forEach((d) => {
    const oddCount = d.dezenas.filter((n) => n % 2 !== 0).length;
    oddCounts[oddCount]++;
  });

  if (chartInstances.parity) chartInstances.parity.destroy();
  chartInstances.parity = new Chart($('chart-parity'), {
    type: 'bar',
    data: {
      labels: Object.keys(oddCounts).map((k) => `${k}í / ${6 - k}p`),
      datasets: [
        {
          label: 'Sorteios',
          data: Object.values(oddCounts),
          backgroundColor: [
            '#FF3B3044', '#FF3B3066', '#FF9500aa',
            '#34C759aa', '#FF9500aa', '#0071E366', '#0071E344',
          ],
          borderColor: [
            '#FF3B30', '#FF3B30', '#FF9500',
            '#34C759', '#FF9500', '#0071E3', '#0071E3',
          ],
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          grid: { color: '#F0F0F0' },
          ticks: { font: { family: "'SF Mono', monospace", size: 11 } },
        },
        x: {
          grid: { display: false },
          ticks: { font: { family: "'SF Mono', monospace", size: 11 } },
        },
      },
    },
  });

  // Sum line chart with rolling average
  const sums = draws.map((d) => d.dezenas.reduce((a, b) => a + b, 0));
  const windowSize = 10;
  const rollingAvg = sums.map((_, i) => {
    const start = Math.max(0, i - windowSize + 1);
    const window = sums.slice(start, i + 1);
    return Math.round(window.reduce((a, b) => a + b, 0) / window.length);
  });

  if (chartInstances.sumLine) chartInstances.sumLine.destroy();
  chartInstances.sumLine = new Chart($('chart-sum-line'), {
    type: 'line',
    data: {
      labels: draws.map((d) => d.concurso),
      datasets: [
        {
          label: 'Soma',
          data: sums,
          borderColor: '#0071E366',
          backgroundColor: '#0071E311',
          fill: true,
          pointRadius: 0,
          borderWidth: 1.5,
          tension: 0.3,
        },
        {
          label: 'Média Móvel (10)',
          data: rollingAvg,
          borderColor: '#FF9500',
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.3,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: {
          position: 'top',
          labels: { font: { size: 12 }, usePointStyle: true, pointStyle: 'line' },
        },
      },
      scales: {
        y: {
          grid: { color: '#F0F0F0' },
          ticks: { font: { family: "'SF Mono', monospace", size: 11 } },
        },
        x: {
          grid: { display: false },
          ticks: {
            maxTicksLimit: 15,
            font: { family: "'SF Mono', monospace", size: 10 },
          },
        },
      },
    },
  });
}

// ── Pairs Tab ────────────────────────────

function renderPairs() {
  const pairsData = getPairs().slice(0, 30);
  const triosData = getTrios().slice(0, 15);

  const pairsGrid = $('pairs-grid');
  pairsGrid.innerHTML = '';
  pairsData.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'pair-card';
    card.innerHTML = `
      <div class="pair-numbers">${p.pair}</div>
      <div class="pair-count">${p.count} vezes</div>
      <div class="pair-rank">#${i + 1}</div>
    `;
    pairsGrid.appendChild(card);
  });

  const triosGrid = $('trios-grid');
  triosGrid.innerHTML = '';
  triosData.forEach((t, i) => {
    const card = document.createElement('div');
    card.className = 'pair-card';
    card.innerHTML = `
      <div class="pair-numbers">${t.trio}</div>
      <div class="pair-count">${t.count} vezes</div>
      <div class="pair-rank">#${i + 1}</div>
    `;
    triosGrid.appendChild(card);
  });
}

// ── Generator ────────────────────────────

const strategies = [
  {
    emoji: '🔥',
    title: 'Mais Quentes',
    desc: 'As 6 dezenas com maior frequência nos sorteios analisados.',
    gen: genHot,
  },
  {
    emoji: '❄️',
    title: 'Mais Frias',
    desc: 'As 6 dezenas com menor frequência — apostando na estatística reversa.',
    gen: genCold,
  },
  {
    emoji: '⚖️',
    title: 'Equilibrado',
    desc: '3 quentes + 3 frias, balanceando 3 pares e 3 ímpares.',
    gen: genBalanced,
  },
  {
    emoji: '📐',
    title: 'Soma Alvo',
    desc: 'Combinação cuja soma se aproxima da média histórica.',
    gen: genTargetSum,
  },
  {
    emoji: '🔗',
    title: 'Baseado em Pares',
    desc: 'Construído a partir dos pares mais frequentes.',
    gen: genPairBased,
  },
  {
    emoji: '🎲',
    title: 'Aleatório Puro',
    desc: '6 dezenas totalmente aleatórias.',
    gen: genRandom,
  },
];

function renderGenerator() {
  const grid = $('gen-grid');
  grid.innerHTML = '';

  strategies.forEach((s, i) => {
    const card = document.createElement('div');
    card.className = 'gen-card';
    card.id = `gen-card-${i}`;
    card.innerHTML = `
      <div class="gen-header">
        <span class="gen-emoji">${s.emoji}</span>
        <span class="gen-title">${s.title}</span>
      </div>
      <div class="gen-desc">${s.desc}</div>
      <div class="gen-balls" id="gen-balls-${i}"></div>
    `;
    grid.appendChild(card);
  });

  // Generate initial set
  strategies.forEach((s, i) => renderGenBalls(i, s.gen()));

  $('gen-all-btn').addEventListener('click', () => {
    strategies.forEach((s, i) => {
      setTimeout(() => renderGenBalls(i, s.gen()), i * 80);
    });
  });
}

function renderGenBalls(idx, nums) {
  const container = $(`gen-balls-${idx}`);
  container.innerHTML = '';
  nums.sort((a, b) => a - b).forEach((n, i) => {
    const ball = document.createElement('div');
    ball.className = 'gen-ball';
    ball.textContent = pad(n);
    ball.style.animationDelay = `${i * 60}ms`;
    container.appendChild(ball);
    requestAnimationFrame(() => ball.classList.add('pop'));
  });
}

function pickRandom(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

function genHot() {
  const pool = getFreqSorted().slice(0, 15).map((d) => d.num);
  return pickRandom(pool, 6);
}

function genCold() {
  const pool = getFreqSorted().slice(-15).map((d) => d.num);
  return pickRandom(pool, 6);
}

function genBalanced() {
  const sorted = getFreqSorted();
  const hotPool = sorted.slice(0, 20).map((d) => d.num);
  const coldPool = sorted.slice(-20).map((d) => d.num);

  let result = [];
  let attempts = 0;
  while (attempts < 200) {
    const hot3 = pickRandom(hotPool, 3);
    const cold3 = pickRandom(
      coldPool.filter((n) => !hot3.includes(n)),
      3
    );
    result = [...hot3, ...cold3];
    const odds = result.filter((n) => n % 2 !== 0).length;
    if (odds === 3) break;
    attempts++;
  }
  return result.length === 6 ? result : genRandom();
}

function genTargetSum() {
  const target = getAvgSum();
  let best = null;
  let bestDiff = Infinity;

  for (let t = 0; t < 500; t++) {
    const nums = genRandom();
    const sum = nums.reduce((a, b) => a + b, 0);
    const diff = Math.abs(sum - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = nums;
      if (diff <= 2) break;
    }
  }
  return best;
}

function genPairBased() {
  const pairs = getPairs();
  const result = new Set();

  for (const p of pairs) {
    if (result.size >= 6) break;
    const [a, b] = p.pair.split('-').map(Number);
    if (result.size < 6) result.add(a);
    if (result.size < 6) result.add(b);
  }

  while (result.size < 6) {
    result.add(Math.floor(Math.random() * 60) + 1);
  }
  return [...result].slice(0, 6);
}

function genRandom() {
  const nums = new Set();
  while (nums.size < 6) {
    nums.add(Math.floor(Math.random() * 60) + 1);
  }
  return [...nums];
}

// ── History Table ────────────────────────

function renderHistory() {
  const body = $('history-body');
  body.innerHTML = '';
  const recent = draws.slice(-50).reverse();

  recent.forEach((d) => {
    const sum = d.dezenas.reduce((a, b) => a + b, 0);
    const evens = d.dezenas.filter((n) => n % 2 === 0).length;
    const odds = 6 - evens;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="td-mono">${fmt(d.concurso)}</td>
      <td>${fmtDate(d.data)}</td>
      <td>${d.dezenas.map((n) => `<span class="num-chip">${pad(n)}</span>`).join('')}</td>
      <td class="td-mono">${sum}</td>
      <td class="td-mono">${evens}</td>
      <td class="td-mono">${odds}</td>
    `;
    body.appendChild(tr);
  });
}

// ── Insights ─────────────────────────────

function addInsightCard(container, title, items) {
  const card = document.createElement('div');
  card.className = 'insight-card';
  card.innerHTML =
    `<h3>${title}</h3>` +
    items
      .map(
        (item) => `
      <div class="insight-item">
        <span class="insight-num" style="color:${item.color}">${item.label}</span>
        <span class="insight-val">${item.value}</span>
      </div>
    `
      )
      .join('');
  container.appendChild(card);
}

function renderInsights() {
  const grid = $('insights-grid');
  grid.innerHTML = '';

  const sorted = getFreqSorted();
  const pairsData = getPairs();
  const sums = draws.map((d) => d.dezenas.reduce((a, b) => a + b, 0));

  // 1 — Hottest 5
  addInsightCard(
    grid,
    '🔥 5 Mais Quentes',
    sorted.slice(0, 5).map((d) => ({
      label: `Dezena ${pad(d.num)}`,
      value: `${d.count} vezes`,
      color: 'var(--green)',
    }))
  );

  // 2 — Coldest 5
  addInsightCard(
    grid,
    '❄️ 5 Mais Frias',
    sorted.slice(-5).reverse().map((d) => ({
      label: `Dezena ${pad(d.num)}`,
      value: `${d.count} vezes`,
      color: 'var(--red)',
    }))
  );

  // 3 — Sum distribution
  const minSum = Math.min(...sums);
  const maxSum = Math.max(...sums);
  const median = [...sums].sort((a, b) => a - b)[Math.floor(sums.length / 2)];
  addInsightCard(grid, '📊 Distribuição de Somas', [
    { label: 'Soma Mínima', value: minSum, color: 'var(--red)' },
    { label: 'Soma Máxima', value: maxSum, color: 'var(--green)' },
    { label: 'Mediana', value: median, color: 'var(--accent)' },
    { label: 'Média', value: getAvgSum(), color: 'var(--accent)' },
  ]);

  // 4 — Parity patterns
  const parityMap = {};
  draws.forEach((d) => {
    const odd = d.dezenas.filter((n) => n % 2 !== 0).length;
    const key = `${odd}í / ${6 - odd}p`;
    parityMap[key] = (parityMap[key] || 0) + 1;
  });
  const paritySorted = Object.entries(parityMap).sort((a, b) => b[1] - a[1]);
  addInsightCard(
    grid,
    '⚖️ Padrões de Paridade',
    paritySorted.map(([k, v]) => ({
      label: k,
      value: `${v}× (${((v / draws.length) * 100).toFixed(1)}%)`,
      color: 'var(--text-primary)',
    }))
  );

  // 5 — Decade coverage
  const rangesDef = [
    { label: '01–09', min: 1, max: 9 },
    { label: '10–19', min: 10, max: 19 },
    { label: '20–29', min: 20, max: 29 },
    { label: '30–39', min: 30, max: 39 },
    { label: '40–49', min: 40, max: 49 },
    { label: '50–60', min: 50, max: 60 },
  ];
  const decadeTotals = rangesDef.map((r) => {
    let count = 0;
    for (let i = r.min; i <= r.max; i++) count += frequency[i] || 0;
    return { label: r.label, value: `${count} aparições`, color: 'var(--accent)' };
  });
  addInsightCard(grid, '📋 Cobertura por Faixa', decadeTotals);

  // 6 — Accumulation stats
  const accCount = draws.filter((d) => d.acumulou).length;
  const noAccCount = draws.length - accCount;
  let maxStreak = 0;
  let currentStreak = 0;
  draws.forEach((d) => {
    if (d.acumulou) {
      currentStreak++;
      maxStreak = Math.max(maxStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  });
  addInsightCard(grid, '💰 Estatísticas de Acúmulo', [
    { label: 'Total de Acúmulos', value: accCount, color: 'var(--red)' },
    { label: 'Com Ganhador', value: noAccCount, color: 'var(--green)' },
    { label: 'Taxa de Acúmulo', value: getAccumRate() + '%', color: 'var(--accent)' },
    { label: 'Maior Sequência de Acúmulos', value: `${maxStreak} sorteios`, color: 'var(--accent)' },
  ]);

  // 7 — Most frequent pairs
  addInsightCard(
    grid,
    '🔗 Pares Mais Frequentes',
    pairsData.slice(0, 5).map((p, i) => ({
      label: `#${i + 1} — ${p.pair}`,
      value: `${p.count} vezes`,
      color: 'var(--accent)',
    }))
  );

  // 8 — Disclaimer
  const disclaimer = document.createElement('div');
  disclaimer.className = 'disclaimer';
  disclaimer.innerHTML = `
    <strong>⚠️ Aviso Importante</strong><br>
    A Mega Sena é um jogo de azar. Cada sorteio é um evento independente — os resultados passados <strong>não influenciam</strong> sorteios futuros.
    As análises estatísticas apresentadas neste dashboard são meramente informativas e não constituem garantia de acerto.
    A probabilidade de acertar as 6 dezenas é de 1 em 50.063.860, independentemente da estratégia utilizada.
    Jogue com responsabilidade.
  `;
  grid.appendChild(disclaimer);
}

// ── Tabs ─────────────────────────────────

function setupTabs() {
  const btns = document.querySelectorAll('.seg-btn');

  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      btns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      const tab = $(`tab-${btn.dataset.tab}`);
      tab.classList.add('active');

      // Re-render charts when their tab becomes visible (Chart.js sizing fix)
      if (btn.dataset.tab === 'decades') {
        Object.values(chartInstances).forEach((c) => c.resize && c.resize());
      }
    });
  });
}

// ── Boot ─────────────────────────────────

loadAllDraws();
