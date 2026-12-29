const STORAGE_KEY = 'meus_investimentos_v1';

const CATEGORY_COLORS = {
  'Ação': '#6366f1',
  'FII': '#10b981',
  'ETF': '#38bdf8',
  'BDR': '#f59e0b',
  'Renda Fixa': '#14b8a6',
  'Outro': '#a855f7'
};

const DIVIDEND_FREQUENCY = {
  // Mensal
  ITUB3: 'Mensal', ITUB4: 'Mensal',
  BBDC3: 'Mensal', BBDC4: 'Mensal',
  BRSR6: 'Mensal',
  // Trimestral (a cada ~3 meses)
  PETR3: 'Trimestral', PETR4: 'Trimestral',
  BBAS3: 'Trimestral',
  SANB3: 'Trimestral', SANB4: 'Trimestral', SANB11: 'Trimestral',
  ITSA3: 'Trimestral', ITSA4: 'Trimestral',
  TAEE3: 'Trimestral', TAEE4: 'Trimestral', TAEE11: 'Trimestral',
  WEGE3: 'Trimestral',
  KLBN3: 'Trimestral', KLBN4: 'Trimestral', KLBN11: 'Trimestral',
  CMIG3: 'Trimestral', CMIG4: 'Trimestral',
  CSMG3: 'Trimestral',
  TRPL4: 'Trimestral', ISAE4: 'Trimestral',
  // Semestral (a cada ~6 meses)
  VALE3: 'Semestral',
  EGIE3: 'Semestral',
  CPLE3: 'Semestral', CPLE6: 'Semestral',
  CXSE3: 'Semestral',
  BBSE3: 'Semestral',
  SAPR3: 'Semestral', SAPR4: 'Semestral', SAPR11: 'Semestral',
  GOAU4: 'Semestral', GGBR4: 'Semestral',
  ABEV3: 'Anual',
  ELET3: 'Anual', ELET6: 'Anual'
};

function getDividendFrequency(ticker, category) {
  const t = ticker.toUpperCase();
  if (state.divFreq && state.divFreq[t]) return state.divFreq[t];
  if (DIVIDEND_FREQUENCY[t]) return DIVIDEND_FREQUENCY[t];
  if (category === 'FII') return 'Mensal';
  return 'Variável';
}

function getFreqBadgeClass(freq) {
  const f = normalizeHeader(freq);
  if (f.includes('mensal')) return 'freq-mensal';
  if (f.includes('trimestral')) return 'freq-trimestral';
  if (f.includes('semestral')) return 'freq-semestral';
  if (f.includes('anual')) return 'freq-anual';
  return 'freq-variavel';
}

function getFreqSubText(freq) {
  const f = normalizeHeader(freq);
  if (f.includes('mensal')) return 'todo mês';
  if (f.includes('trimestral')) return 'a cada ~3 meses';
  if (f.includes('semestral')) return 'a cada ~6 meses';
  if (f.includes('anual')) return '1x por ano';
  return 'sem agenda fixa';
}

let state = loadState();

function defaultState() {
  return {
    operations: [],
    fixedIncome: [],   // [{ id, name, institution, amount, date, rateType, rateValue, taxFree }]
    dividendEvents: [],// [{ id, date, ticker, eventType, amount }]
    quotes: {},        // { PETR4: { price: 36.5, updatedAt: iso } }
    dividends: {},     // { PETR4: 0.45 } (estimativa mensal por cota)
    divFreq: {},       // { PETR4: 'Trimestral' }
    rates: {
      selic: 14.25,
      cdi: 14.15,
      ipca: 4.5,
      updatedAt: null
    },
    bcbHistory: {
      cdi: [],     // [{ d: 'YYYY-MM-DD', v: 0.055131 }]
      selic: [],   // [{ d: 'YYYY-MM-DD', v: 0.055131 }]
      updatedAt: null
    },
    brapiToken: '',
    lastSync: null
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const def = defaultState();
    return {
      ...def,
      ...parsed,
      rates: { ...def.rates, ...(parsed.rates || {}) },
      bcbHistory: { ...def.bcbHistory, ...(parsed.bcbHistory || {}) }
    };
  } catch {
    return defaultState();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// Formatação
const fmtBRL = (v) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);

const fmtNum = (v) =>
  new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 }).format(v || 0);

const fmtPct = (v) =>
  `${v >= 0 ? '+' : ''}${v.toFixed(2).replace('.', ',')}%`;

const fmtDate = (iso) => {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

// Toast
let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

// Calcula posições consolidadas a partir do histórico (preço médio ponderado)
function computePortfolio() {
  const map = {};
  const sorted = [...state.operations].sort((a, b) => a.date.localeCompare(b.date));

  for (const op of sorted) {
    const t = op.ticker.toUpperCase();
    if (!map[t]) {
      map[t] = {
        ticker: t,
        category: op.category || 'Ação',
        qty: 0,
        avgPrice: 0,
        invested: 0
      };
    }
    const pos = map[t];
    pos.category = op.category || pos.category;

    if (op.type === 'buy') {
      const totalCost = pos.qty * pos.avgPrice + op.qty * op.price;
      pos.qty += op.qty;
      pos.avgPrice = pos.qty > 0 ? totalCost / pos.qty : 0;
    } else if (op.type === 'sell') {
      pos.qty = Math.max(0, pos.qty - op.qty);
      if (pos.qty === 0) pos.avgPrice = 0;
    }
    pos.invested = pos.qty * pos.avgPrice;
  }

  return Object.values(map)
    .filter((p) => p.qty > 0.000001)
    .map((p) => {
      const quote = state.quotes[p.ticker];
      const currentPrice = quote && quote.price > 0 ? quote.price : p.avgPrice;
      const hasLiveQuote = Boolean(quote && quote.price > 0);
      const currentTotal = p.qty * currentPrice;
      const profit = currentTotal - p.invested;
      const profitPct = p.invested > 0 ? (profit / p.invested) * 100 : 0;
      const divPerShare = state.dividends[p.ticker] || 0;
      const divMonthly = p.qty * divPerShare;
      return {
        ...p,
        currentPrice,
        hasLiveQuote,
        currentTotal,
        profit,
        profitPct,
        divPerShare,
        divMonthly,
        divYearly: divMonthly * 12
      };
    })
    .sort((a, b) => b.currentTotal - a.currentTotal);
}

// Cálculos de Renda Fixa (usando Selic/CDI/IPCA do Banco Central)
function getIRRate(dateStr, taxFree) {
  if (taxFree) return 0;
  if (!dateStr) return 0.225;
  const days = Math.max(0, (Date.now() - new Date(dateStr + 'T00:00:00').getTime()) / 86400000);
  if (days <= 180) return 0.225;
  if (days <= 360) return 0.20;
  if (days <= 720) return 0.175;
  return 0.15;
}

function isoToBR(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function brToIso(br) {
  const [d, m, y] = br.split('/');
  return `${y}-${m}-${d}`;
}

function countWeekdaysApprox(startIso, endIso) {
  if (!startIso || startIso >= endIso) return 0;
  let count = 0;
  const cur = new Date(startIso + 'T00:00:00');
  const end = new Date(endIso + 'T00:00:00');
  cur.setDate(cur.getDate() + 1);
  while (cur <= end) {
    const day = cur.getDay();
    if (day !== 0 && day !== 6) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

function calcAnnualRate(rateType, rateValue, selic, cdi, ipca) {
  if (rateType === 'cdi') return { annualRate: (rateValue / 100) * cdi, rateLabel: `${fmtNum(rateValue)}% CDI` };
  if (rateType === 'selic') return { annualRate: (rateValue / 100) * selic, rateLabel: `${fmtNum(rateValue)}% Selic` };
  if (rateType === 'ipca') return { annualRate: ((1 + ipca / 100) * (1 + rateValue / 100) - 1) * 100, rateLabel: `IPCA + ${fmtNum(rateValue)}%` };
  return { annualRate: rateValue, rateLabel: `${fmtNum(rateValue)}% a.a.` };
}

function calcGrowthFactor(startDate, today, rateType, rateValue, annualRate, cdiHist, selicHist) {
  let factor = 1;
  let businessDays = 0;
  let usedHistory = false;
  const pct = rateValue / 100;

  if (startDate && startDate < today) {
    if ((rateType === 'cdi' && cdiHist.length > 0) || (rateType === 'selic' && selicHist.length > 0)) {
      const series = rateType === 'cdi' ? cdiHist : selicHist;
      if (series[0].d <= startDate) {
        for (const entry of series) {
          if (entry.d > startDate && entry.d <= today) {
            factor *= 1 + (entry.v / 100) * pct;
            businessDays++;
          }
        }
        usedHistory = true;
      }
    }

    if (!usedHistory && (rateType === 'pre' || rateType === 'ipca') && cdiHist.length > 0 && cdiHist[0].d <= startDate) {
      for (const entry of cdiHist) {
        if (entry.d > startDate && entry.d <= today) businessDays++;
      }
      factor = Math.pow(1 + annualRate / 100, businessDays / 252);
      usedHistory = true;
    }

    if (!usedHistory) {
      businessDays = countWeekdaysApprox(startDate, today);
      factor = Math.pow(1 + annualRate / 100, businessDays / 252);
    }
  }

  return { factor, businessDays, usedHistory };
}

function computeFixedIncome() {
  const { selic, cdi, ipca } = state.rates;
  const today = new Date().toISOString().slice(0, 10);
  const cdiHist = (state.bcbHistory && state.bcbHistory.cdi) || [];
  const selicHist = (state.bcbHistory && state.bcbHistory.selic) || [];

  return state.fixedIncome.map((item) => {
    const main = calcAnnualRate(item.rateType, item.rateValue, selic, cdi, ipca);
    const annualRate = main.annualRate;
    const rateLabel = main.rateLabel;

    const hasCap = Number(item.capLimit) > 0 && item.excessRate !== '' && item.excessRate != null && !isNaN(Number(item.excessRate));
    const capLimit = hasCap ? Number(item.capLimit) : 0;
    const excessRateVal = hasCap ? Number(item.excessRate) : item.rateValue;
    const excess = hasCap ? calcAnnualRate(item.rateType, excessRateVal, selic, cdi, ipca) : null;

    const tier1Amount = hasCap ? Math.min(item.amount, capLimit) : item.amount;
    const tier2Amount = hasCap ? Math.max(0, item.amount - capLimit) : 0;

    const movements = Array.isArray(item.movements)
      ? [...item.movements].sort((a, b) => a.date.localeCompare(b.date))
      : [];

    const ir = getIRRate(item.date, item.taxFree);
    const currentMonthKey = today.slice(0, 7); // YYYY-MM
    let currentGross = item.amount;
    let totalDeposited = item.amount;
    let businessDays = 0;
    let usedHistory = false;
    let net1 = 0;
    let net2 = 0;
    let todayYieldGross = 0;
    let monthYieldGross = 0;
    let lastYieldDate = '';

    // Simulação unificada dia a dia (funciona com ou sem movimentações + teto promocional)
    const series = item.rateType === 'selic' ? selicHist : cdiHist;
    const pct1 = item.rateValue / 100;
    const pct2 = excessRateVal / 100;

    let bDays = [];
    if (series.length > 0 && item.date && series[0].d <= item.date) {
      bDays = series.filter((e) => e.d > item.date && e.d <= today);
      usedHistory = true;
    } else if (item.date && item.date < today) {
      const cur = new Date(item.date + 'T00:00:00');
      const end = new Date(today + 'T00:00:00');
      const dailyApprox1 = (Math.pow(1 + annualRate / 100, 1 / 252) - 1) * 100;
      cur.setDate(cur.getDate() + 1);
      while (cur <= end) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) {
          bDays.push({ d: cur.toISOString().slice(0, 10), v: dailyApprox1, approx: true });
        }
        cur.setDate(cur.getDate() + 1);
      }
    }

    let bal = item.amount;
    let movIdx = 0;
    const applyMovementsUpTo = (limitDate) => {
      while (movIdx < movements.length && movements[movIdx].date <= limitDate) {
        const mv = movements[movIdx];
        if (mv.type === 'deposit') {
          bal += mv.amount;
          totalDeposited += mv.amount;
        } else {
          const take = Math.min(bal, mv.amount);
          bal = Math.max(0, bal - take);
          totalDeposited = Math.max(0, totalDeposited - mv.amount);
        }
        movIdx++;
      }
    };

    for (const entry of bDays) {
      applyMovementsUpTo(entry.d);
      const t1 = hasCap ? Math.min(bal, capLimit) : bal;
      const t2 = hasCap ? Math.max(0, bal - capLimit) : 0;
      let dayYield = 0;
      if (!entry.approx && (item.rateType === 'cdi' || item.rateType === 'selic')) {
        dayYield = t1 * (entry.v / 100) * pct1 + t2 * (entry.v / 100) * pct2;
      } else {
        const r1 = Math.pow(1 + annualRate / 100, 1 / 252) - 1;
        const r2 = excess ? Math.pow(1 + excess.annualRate / 100, 1 / 252) - 1 : 0;
        dayYield = t1 * r1 + t2 * r2;
      }
      bal += dayYield;
      todayYieldGross = dayYield;
      lastYieldDate = entry.d;
      if (entry.d.slice(0, 7) === currentMonthKey) {
        monthYieldGross += dayYield;
      }
      businessDays++;
    }

    // Aplica movimentações feitas após o último dia útil (ex: fim de semana / hoje)
    applyMovementsUpTo(today);

    currentGross = bal;
    const grossGain = currentGross - totalDeposited;
    const gainNet = grossGain * (1 - ir);
    const currentNet = totalDeposited + gainNet;
    const gainPct = totalDeposited > 0 ? (gainNet / totalDeposited) * 100 : 0;
    const todayYieldNet = todayYieldGross * (1 - ir);
    const monthYieldNet = monthYieldGross * (1 - ir);

    net1 = hasCap ? Math.min(currentNet, capLimit) : currentNet;
    net2 = hasCap ? Math.max(0, currentNet - capLimit) : 0;

    const mRate1 = Math.pow(1 + annualRate / 100, 1 / 12) - 1;
    const mRate2 = excess ? Math.pow(1 + excess.annualRate / 100, 1 / 12) - 1 : 0;

    const monthlyNet = (net1 * mRate1 + net2 * mRate2) * (1 - ir);
    const yearlyNet = (net1 * (annualRate / 100) + net2 * (excess ? excess.annualRate / 100 : 0)) * (1 - ir);

    // Projeção até o vencimento (opcional) a partir do saldo atual líquido
    let maturityNet = null;
    let timeLeftLabel = '';
    if (item.maturityDate) {
      const matMs = new Date(item.maturityDate + 'T00:00:00').getTime();
      const daysLeft = Math.max(0, (matMs - Date.now()) / 86400000);
      if (daysLeft > 0) {
        const yearsLeft = daysLeft / 365.25;
        const futGross1 = net1 * Math.pow(1 + annualRate / 100, yearsLeft);
        const futGross2 = net2 > 0 && excess ? net2 * Math.pow(1 + excess.annualRate / 100, yearsLeft) : 0;
        const futGain = (futGross1 + futGross2) - currentNet;
        const appMs = item.date ? new Date(item.date + 'T00:00:00').getTime() : Date.now();
        const totalDays = Math.max(0, (matMs - appMs) / 86400000);
        const matIR = item.taxFree ? 0 : (totalDays <= 180 ? 0.225 : totalDays <= 360 ? 0.20 : totalDays <= 720 ? 0.175 : 0.15);
        maturityNet = currentNet + futGain * (1 - matIR);

        const totalMonths = Math.round(daysLeft / 30.44);
        const y = Math.floor(totalMonths / 12);
        const m = totalMonths % 12;
        if (y > 0) timeLeftLabel = m > 0 ? `${y}a ${m}m` : `${y}a`;
        else if (m > 0) timeLeftLabel = `${m}m`;
        else timeLeftLabel = `${Math.ceil(daysLeft)}d`;
      } else {
        maturityNet = currentNet;
        timeLeftLabel = 'vencido';
      }
    }

    const rateSubLabel = hasCap
      ? (currentNet > capLimit
        ? `até ${fmtBRL(capLimit)} • exc: ${excess.rateLabel}`
        : `até ${fmtBRL(capLimit)} (exc: ${excess.rateLabel})`)
      : `${annualRate.toFixed(2).replace('.', ',')}% a.a.`;

    return {
      ...item,
      totalDeposited,
      movementsCount: movements.length,
      annualRate,
      rateLabel,
      rateSubLabel,
      ir,
      businessDays,
      usedHistory,
      currentGross,
      currentNet,
      gainNet,
      gainPct,
      todayYieldNet,
      monthYieldNet,
      lastYieldDate,
      monthlyNet,
      yearlyNet,
      maturityNet,
      timeLeftLabel
    };
  });
}

function render() {
  const portfolio = computePortfolio();
  const fixedList = computeFixedIncome();

  // KPIs consolidados (Renda Variável + Renda Fixa com juros diários)
  const rvInvested = portfolio.reduce((s, p) => s + p.invested, 0);
  const rvCurrent = portfolio.reduce((s, p) => s + p.currentTotal, 0);
  const rfInvested = fixedList.reduce((s, f) => s + (f.totalDeposited ?? f.amount), 0);
  const rfCurrent = fixedList.reduce((s, f) => s + f.currentNet, 0);

  const totalInvested = rvInvested + rfInvested;
  const totalCurrent = rvCurrent + rfCurrent;
  const totalProfit = totalCurrent - totalInvested;
  const totalProfitPct = totalInvested > 0 ? (totalProfit / totalInvested) * 100 : 0;

  const rvDivMonthly = portfolio.reduce((s, p) => s + p.divMonthly, 0);
  const rfMonthly = fixedList.reduce((s, f) => s + f.monthlyNet, 0);
  const totalIncomeMonthly = rvDivMonthly + rfMonthly;
  const totalAssets = portfolio.length + fixedList.length;

  document.getElementById('kpiCurrent').textContent = fmtBRL(totalCurrent);
  document.getElementById('kpiAssetsCount').textContent =
    `${totalAssets} ${totalAssets === 1 ? 'ativo' : 'ativos'} (${portfolio.length} B3 • ${fixedList.length} RF)`;
  document.getElementById('kpiInvested').textContent = fmtBRL(totalInvested);

  const profitEl = document.getElementById('kpiProfit');
  profitEl.textContent = `${totalProfit >= 0 ? '+' : ''}${fmtBRL(totalProfit)}`;
  profitEl.className = `kpi-value ${totalProfit > 0 ? 'pos' : totalProfit < 0 ? 'neg' : ''}`;

  const pctEl = document.getElementById('kpiProfitPct');
  pctEl.textContent = fmtPct(totalProfitPct);
  pctEl.className = `kpi-badge ${totalProfit > 0 ? 'badge-pos' : totalProfit < 0 ? 'badge-neg' : ''}`;

  document.getElementById('kpiDivMonthly').innerHTML = `${fmtBRL(totalIncomeMonthly)}<small>/mês</small>`;
  document.getElementById('kpiDivYearly').textContent =
    `Div: ${fmtBRL(rvDivMonthly)} • RF: ${fmtBRL(rfMonthly)}`;

  if (state.lastSync) {
    const dt = new Date(state.lastSync);
    document.getElementById('lastUpdateText').textContent =
      `Atualizado em ${dt.toLocaleDateString('pt-BR')} às ${dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }

  // Pills BCB
  document.getElementById('pillSelic').textContent = `${state.rates.selic.toFixed(2).replace('.', ',')}%`;
  document.getElementById('pillCdi').textContent = `${state.rates.cdi.toFixed(2).replace('.', ',')}%`;
  document.getElementById('pillIpca').textContent = `${state.rates.ipca.toFixed(2).replace('.', ',')}%`;

  renderAllocation(portfolio, rfCurrent, totalCurrent);
  renderPortfolioTable(portfolio);
  renderFixedTable(fixedList);
  renderHistoryTable();
  renderDividendsTable(portfolio);
  renderDividendEvents();
}

function renderAllocation(portfolio, rfTotal, totalCurrent) {
  const sec = document.getElementById('allocationSection');
  if ((portfolio.length === 0 && rfTotal <= 0) || totalCurrent <= 0) {
    sec.hidden = true;
    return;
  }
  sec.hidden = false;

  const byCat = {};
  for (const p of portfolio) {
    byCat[p.category] = (byCat[p.category] || 0) + p.currentTotal;
  }
  if (rfTotal > 0) {
    byCat['Renda Fixa'] = (byCat['Renda Fixa'] || 0) + rfTotal;
  }

  const entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const bar = document.getElementById('allocationBar');
  const legend = document.getElementById('allocationLegend');

  bar.innerHTML = entries
    .map(([cat, val]) => {
      const pct = (val / totalCurrent) * 100;
      const color = CATEGORY_COLORS[cat] || '#64748b';
      return `<div class="alloc-seg" style="width:${pct.toFixed(2)}%;background:${color}" title="${cat}: ${pct.toFixed(1)}%"></div>`;
    })
    .join('');

  legend.innerHTML = entries
    .map(([cat, val]) => {
      const pct = (val / totalCurrent) * 100;
      const color = CATEGORY_COLORS[cat] || '#64748b';
      return `<span class="legend-item"><span class="legend-dot" style="background:${color}"></span>${cat} (${pct.toFixed(1)}%)</span>`;
    })
    .join('');
}

function renderPortfolioTable(portfolio) {
  const tbody = document.getElementById('portfolioBody');
  const empty = document.getElementById('portfolioEmpty');

  if (portfolio.length === 0) {
    tbody.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  tbody.innerHTML = portfolio
    .map((p) => {
      const cls = p.profit > 0 ? 'pos' : p.profit < 0 ? 'neg' : '';
      return `
        <tr>
          <td>
            <div class="ticker-cell">
              <span class="ticker-name">${p.ticker}</span>
              <span class="tag">${p.category}</span>
            </div>
          </td>
          <td class="num">${fmtNum(p.qty)}</td>
          <td class="num">${fmtBRL(p.avgPrice)}</td>
          <td class="num">
            <button class="editable-link" onclick="openEditAsset('${p.ticker}')" title="Clique para editar preço/dividendo">
              ${fmtBRL(p.currentPrice)}
            </button>
            ${!p.hasLiveQuote ? '<span class="sub-val">preço médio</span>' : ''}
          </td>
          <td class="num"><strong>${fmtBRL(p.currentTotal)}</strong></td>
          <td class="num ${cls}">
            ${p.profit >= 0 ? '+' : ''}${fmtBRL(p.profit)}
            <span class="sub-val ${cls}">${fmtPct(p.profitPct)}</span>
          </td>
          <td class="num accent-green">
            <button class="editable-link" onclick="openEditAsset('${p.ticker}')">
              ${fmtBRL(p.divMonthly)}
            </button>
          </td>
          <td class="num">
            <button class="btn btn-ghost btn-sm" onclick="openEditAsset('${p.ticker}')">Editar</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderHistoryTable() {
  const tbody = document.getElementById('historyBody');
  const empty = document.getElementById('historyEmpty');
  const tickerSel = document.getElementById('historyFilterTicker');
  const typeSel = document.getElementById('historyFilterType');
  const clearBtn = document.getElementById('btnClearHistoryFilter');
  const summaryEl = document.getElementById('historySummary');

  const selectedTicker = tickerSel ? tickerSel.value : '';
  const selectedType = typeSel ? typeSel.value : '';

  // Atualiza opções de ativos mantendo a seleção atual
  if (tickerSel) {
    const tickers = [...new Set(state.operations.map((o) => o.ticker.toUpperCase()))].sort();
    tickerSel.innerHTML =
      '<option value="">Todos os ativos</option>' +
      tickers.map((t) => `<option value="${t}"${t === selectedTicker ? ' selected' : ''}>${t}</option>`).join('');
  }

  if (clearBtn) {
    clearBtn.hidden = !selectedTicker && !selectedType;
  }

  if (state.operations.length === 0) {
    tbody.innerHTML = '';
    empty.querySelector('p').textContent = 'Nenhuma operação registrada.';
    empty.hidden = false;
    if (summaryEl) summaryEl.textContent = '';
    return;
  }

  const filtered = state.operations
    .filter((op) => {
      if (selectedTicker && op.ticker.toUpperCase() !== selectedTicker) return false;
      if (selectedType && op.type !== selectedType) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const sumTotal = filtered.reduce((s, op) => s + op.qty * op.price, 0);
  if (summaryEl) {
    summaryEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'operação' : 'operações'} • Total: ${fmtBRL(sumTotal)}`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = '';
    empty.querySelector('p').textContent = 'Nenhuma operação encontrada para esse filtro.';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  tbody.innerHTML = filtered
    .map((op) => {
      const total = op.qty * op.price;
      const isBuy = op.type === 'buy';
      return `
        <tr>
          <td>${fmtDate(op.date)}</td>
          <td><span class="tag ${isBuy ? 'tag-buy' : 'tag-sell'}">${isBuy ? 'Compra' : 'Venda'}</span></td>
          <td><strong>${op.ticker}</strong></td>
          <td class="num">${fmtNum(op.qty)}</td>
          <td class="num">${fmtBRL(op.price)}</td>
          <td class="num"><strong>${fmtBRL(total)}</strong></td>
          <td class="sub-val" style="display:table-cell">${op.note || '-'}</td>
          <td class="num">
            <button class="btn btn-danger btn-sm" onclick="deleteOperation('${op.id}')" title="Excluir">Excluir</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderDividendsTable(portfolio) {
  const tbody = document.getElementById('dividendsBody');
  const empty = document.getElementById('dividendsEmpty');

  if (portfolio.length === 0) {
    tbody.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  tbody.innerHTML = portfolio
    .map((p) => {
      const yoc = p.invested > 0 ? (p.divYearly / p.invested) * 100 : 0;
      const freq = getDividendFrequency(p.ticker, p.category);
      const freqCls = getFreqBadgeClass(freq);
      return `
        <tr>
          <td>
            <div class="ticker-cell">
              <span class="ticker-name">${p.ticker}</span>
              <span class="tag">${p.category}</span>
            </div>
          </td>
          <td>
            <span class="freq-badge ${freqCls}">${freq}</span>
            <span class="sub-val">${getFreqSubText(freq)}</span>
          </td>
          <td class="num">${fmtNum(p.qty)}</td>
          <td class="num">
            <button class="editable-link" onclick="openEditAsset('${p.ticker}')">
              ${fmtBRL(p.divPerShare)}
            </button>
          </td>
          <td class="num accent-green"><strong>${fmtBRL(p.divMonthly)}</strong></td>
          <td class="num">${fmtBRL(p.divYearly)}</td>
          <td class="num">${yoc.toFixed(2).replace('.', ',')}%</td>
        </tr>
      `;
    })
    .join('');
}

function renderFixedTable(fixedList) {
  const tbody = document.getElementById('fixedBody');
  const empty = document.getElementById('fixedEmpty');

  const rfInvested = fixedList.reduce((s, f) => s + (f.totalDeposited ?? f.amount), 0);
  const rfCurrent = fixedList.reduce((s, f) => s + f.currentNet, 0);
  const rfGain = rfCurrent - rfInvested;
  const rfToday = fixedList.reduce((s, f) => s + (f.todayYieldNet || 0), 0);
  const rfMonth = fixedList.reduce((s, f) => s + (f.monthYieldNet || 0), 0);
  const rfMonthly = fixedList.reduce((s, f) => s + f.monthlyNet, 0);
  const latestDate = fixedList.map((f) => f.lastYieldDate).filter(Boolean).sort().pop() || '';

  document.getElementById('rfTotal').textContent = fmtBRL(rfCurrent);
  document.getElementById('rfGain').textContent = `Total acumulado: ${rfGain >= 0 ? '+' : ''}${fmtBRL(rfGain)}`;
  document.getElementById('rfToday').textContent = `${rfToday >= 0 ? '+' : ''}${fmtBRL(rfToday)}`;
  document.getElementById('rfTodayDate').textContent = latestDate ? `Ref. ${fmtDate(latestDate)}` : 'Aguardando d.ú.';
  document.getElementById('rfMonth').textContent = `${rfMonth >= 0 ? '+' : ''}${fmtBRL(rfMonth)}`;
  document.getElementById('rfMonthlyEst').textContent = `Est. mês cheio: ${fmtBRL(rfMonthly)}`;

  if (fixedList.length === 0) {
    tbody.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  tbody.innerHTML = fixedList
    .map((f) => `
      <tr>
        <td>
          <div class="ticker-cell">
            <span class="ticker-name">${f.name}</span>
            ${f.taxFree ? '<span class="tag tag-buy">Isento IR</span>' : ''}
          </div>
          <span class="sub-val">Desde ${fmtDate(f.date)} • ${f.businessDays} d.ú.${f.movementsCount ? ` • ${f.movementsCount} mov.` : ''}</span>
        </td>
        <td>${f.institution}</td>
        <td class="num">
          <strong>${fmtBRL(f.currentNet)}</strong>
          <span class="sub-val">${fmtBRL(f.totalDeposited ?? f.amount)} <span class="pos">(+${fmtBRL(f.gainNet)})</span></span>
        </td>
        <td class="num">
          <strong class="accent-green">+${fmtBRL(f.todayYieldNet || 0)}</strong>
          <span class="sub-val">Mês: +${fmtBRL(f.monthYieldNet || 0)}</span>
        </td>
        <td class="num">
          ${f.rateLabel}
          <span class="sub-val">${f.rateSubLabel}</span>
        </td>
        <td class="num accent-green"><strong>${fmtBRL(f.monthlyNet)}</strong></td>
        <td class="num">
          ${f.maturityNet != null
            ? `<strong>${fmtBRL(f.maturityNet)}</strong><span class="sub-val">${fmtDate(f.maturityDate)} • ${f.timeLeftLabel}</span>`
            : '<span class="sub-val">-</span>'}
        </td>
        <td class="num">
          ${String(f.name || '').trim().toLowerCase().startsWith('cofrinho')
            ? `<button class="btn btn-ghost btn-sm" onclick="openRfMovements('${f.id}')" title="Aportes e resgates">Mov.</button>`
            : ''}
          <button class="btn btn-ghost btn-sm" onclick="editFixed('${f.id}')">Editar</button>
          <button class="btn btn-danger btn-sm" onclick="deleteFixed('${f.id}')">Excluir</button>
        </td>
      </tr>
    `)
    .join('');
}

function renderDividendEvents() {
  const sec = document.getElementById('divEventsSection');
  const tbody = document.getElementById('divEventsBody');
  const today = new Date().toISOString().slice(0, 10);

  let received = 0;
  let provisioned = 0;
  for (const ev of state.dividendEvents) {
    if (ev.date > today) provisioned += ev.amount;
    else received += ev.amount;
  }

  const portfolio = computePortfolio();
  const projectedMonthly = portfolio.reduce((s, p) => s + p.divMonthly, 0);

  document.getElementById('divReceivedTotal').textContent = fmtBRL(received);
  document.getElementById('divProvisionedTotal').textContent = fmtBRL(provisioned);
  document.getElementById('divProjectedMonthly').textContent = fmtBRL(projectedMonthly);

  if (state.dividendEvents.length === 0) {
    sec.hidden = true;
    tbody.innerHTML = '';
    return;
  }

  sec.hidden = false;
  const sorted = [...state.dividendEvents].sort((a, b) => b.date.localeCompare(a.date));

  tbody.innerHTML = sorted
    .map((ev) => {
      const isProv = ev.date > today;
      return `
        <tr>
          <td>${fmtDate(ev.date)}</td>
          <td><span class="tag ${isProv ? 'tag-prov' : 'tag-buy'}">${isProv ? 'Provisionado' : 'Recebido'}</span></td>
          <td><strong>${ev.ticker}</strong></td>
          <td>${ev.eventType}</td>
          <td class="num accent-green"><strong>${fmtBRL(ev.amount)}</strong></td>
          <td class="num">
            <button class="btn btn-danger btn-sm" onclick="deleteDivEvent('${ev.id}')">Excluir</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

// Histórico diário real do CDI (série 12) e Selic (série 11) via Banco Central
async function refreshBCBHistory() {
  if (!state.fixedIncome || state.fixedIncome.length === 0) return false;

  const dates = state.fixedIncome.map((f) => f.date).filter(Boolean).sort();
  if (!dates.length) return false;

  const earliest = dates[0];
  const today = new Date().toISOString().slice(0, 10);
  if (earliest >= today) return false;

  const startBR = isoToBR(earliest);
  const endBR = isoToBR(today);

  try {
    const [resCdi, resSelic] = await Promise.all([
      fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=${startBR}&dataFinal=${endBR}`),
      fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.11/dados?formato=json&dataInicial=${startBR}&dataFinal=${endBR}`)
    ]);

    let changed = false;
    if (!state.bcbHistory) state.bcbHistory = { cdi: [], selic: [], updatedAt: null };

    if (resCdi.ok) {
      const data = await resCdi.json();
      if (Array.isArray(data) && data.length > 0) {
        state.bcbHistory.cdi = data
          .map((row) => ({ d: brToIso(row.data), v: parseFloat(row.valor) }))
          .filter((r) => !isNaN(r.v));
        changed = true;
      }
    }

    if (resSelic.ok) {
      const data = await resSelic.json();
      if (Array.isArray(data) && data.length > 0) {
        state.bcbHistory.selic = data
          .map((row) => ({ d: brToIso(row.data), v: parseFloat(row.valor) }))
          .filter((r) => !isNaN(r.v));
        changed = true;
      }
    }

    if (changed) {
      state.bcbHistory.updatedAt = new Date().toISOString();
      saveState();
      render();
    }
    return changed;
  } catch {
    return false;
  }
}

// API oficial do Banco Central (Selic Meta série 432 + IPCA 12m série 13522 + histórico diário 12/11)
async function refreshBCBRates(silent = false) {
  try {
    const [resSelic, resIpca] = await Promise.all([
      fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json'),
      fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.13522/dados/ultimos/1?formato=json')
    ]);

    let changed = false;
    if (resSelic.ok) {
      const d = await resSelic.json();
      const val = parseFloat(d?.[0]?.valor);
      if (!isNaN(val) && val > 0) {
        state.rates.selic = val;
        state.rates.cdi = Math.max(0, +(val - 0.10).toFixed(2));
        changed = true;
      }
    }
    if (resIpca.ok) {
      const d = await resIpca.json();
      const val = parseFloat(d?.[0]?.valor);
      if (!isNaN(val) && val >= 0) {
        state.rates.ipca = val;
        changed = true;
      }
    }

    const histOk = await refreshBCBHistory();
    if (changed || histOk) {
      state.rates.updatedAt = new Date().toISOString();
      state.lastSync = new Date().toISOString();
      saveState();
      render();
      if (!silent) showToast(`Selic (${state.rates.selic.toFixed(2)}%) e CDI diário atualizados!`);
    }
    return changed || histOk;
  } catch {
    return false;
  }
}

// Cotações ao vivo (brapi.dev) + Taxas BCB
async function refreshQuotes() {
  const btn = document.getElementById('btnRefresh');
  btn.classList.add('spinning');
  btn.disabled = true;

  const bcbOk = await refreshBCBRates(true);
  const portfolio = computePortfolio();

  if (portfolio.length === 0) {
    if (bcbOk) {
      showToast(`Selic (${state.rates.selic.toFixed(2)}%) e CDI atualizados!`);
    } else {
      showToast('Adicione um ativo ou verifique sua conexão.');
    }
    btn.classList.remove('spinning');
    btn.disabled = false;
    return;
  }

  let updated = 0;
  let divUpdated = 0;
  let needsToken = false;
  const oneYearAgo = Date.now() - 365 * 86400 * 1000;

  for (const p of portfolio) {
    try {
      const qs = new URLSearchParams();
      if (state.brapiToken) qs.set('token', state.brapiToken);
      qs.set('dividends', 'true');

      let res = await fetch(`https://brapi.dev/api/quote/${encodeURIComponent(p.ticker)}?${qs.toString()}`);

      // Se o plano grátis bloquear dividends=true, tenta só a cotação normal
      if (!res.ok && res.status !== 401 && res.status !== 403) {
        const plainQs = state.brapiToken ? `?token=${encodeURIComponent(state.brapiToken)}` : '';
        res = await fetch(`https://brapi.dev/api/quote/${encodeURIComponent(p.ticker)}${plainQs}`);
      }

      if (res.status === 401 || res.status === 403) {
        needsToken = true;
        continue;
      }
      if (!res.ok) continue;
      const data = await res.json();
      const item = data.results && data.results[0];
      if (item && typeof item.regularMarketPrice === 'number') {
        state.quotes[p.ticker] = {
          price: item.regularMarketPrice,
          updatedAt: new Date().toISOString()
        };
        updated++;

        // Calcula dividendo médio mensal por cota e frequência (últimos 12 meses)
        const cashDivs = item.dividendsData && item.dividendsData.cashDividends;
        if (Array.isArray(cashDivs) && cashDivs.length > 0) {
          const recentDates = new Set();
          const total12m = cashDivs.reduce((sum, d) => {
            const dt = d.paymentDate || d.lastDatePrior;
            const ts = dt ? new Date(dt).getTime() : 0;
            const rate = Number(d.rate || 0);
            if (ts >= oneYearAgo && rate > 0) {
              recentDates.add(String(dt).slice(0, 7));
              return sum + rate;
            }
            return sum;
          }, 0);
          if (total12m > 0) {
            state.dividends[p.ticker] = +(total12m / 12).toFixed(4);
            divUpdated++;
          }
          if (!state.divFreq) state.divFreq = {};
          const count = recentDates.size;
          if (count >= 10) state.divFreq[p.ticker] = 'Mensal';
          else if (count >= 4) state.divFreq[p.ticker] = 'Trimestral';
          else if (count >= 2) state.divFreq[p.ticker] = 'Semestral';
          else if (count === 1) state.divFreq[p.ticker] = 'Anual';
        }
      }
    } catch {
      // ignora erro individual
    }
  }

  if (updated > 0) {
    state.lastSync = new Date().toISOString();
    saveState();
    render();
    const divMsg = divUpdated > 0 ? ` • ${divUpdated} dividendo(s) estimado(s)` : '';
    showToast(`${updated} ${updated === 1 ? 'cotação' : 'cotações'} e Selic atualizadas!${divMsg}`);
  } else if (needsToken) {
    showToast('Selic atualizada. Para ações da B3, cole um token grátis da brapi.dev em ⚙.');
  } else if (bcbOk) {
    showToast(`Selic (${state.rates.selic.toFixed(2)}%) atualizada!`);
  } else {
    showToast('Não foi possível atualizar agora. Você pode editar manualmente.');
  }

  btn.classList.remove('spinning');
  btn.disabled = false;
}

// Modais
function openModal(id) {
  document.getElementById(id).hidden = false;
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
}

window.openEditAsset = function (ticker) {
  document.getElementById('editAssetTitle').textContent = `Editar ${ticker}`;
  document.getElementById('editTicker').value = ticker;
  document.getElementById('editCurrentPrice').value = state.quotes[ticker]?.price ?? '';
  document.getElementById('editDivMonthly').value = state.dividends[ticker] ?? '';
  openModal('editAssetModal');
};

window.deleteOperation = function (id) {
  if (!confirm('Excluir esta operação do histórico?')) return;
  state.operations = state.operations.filter((o) => o.id !== id);
  saveState();
  render();
  showToast('Operação removida.');
};

window.editFixed = function (id) {
  const item = state.fixedIncome.find((f) => f.id === id);
  if (!item) return;
  document.getElementById('fixedModalTitle').textContent = 'Editar Renda Fixa / Cofrinho';
  document.getElementById('rfId').value = item.id;
  document.getElementById('rfName').value = item.name;
  document.getElementById('rfInst').value = item.institution;
  document.getElementById('rfAmount').value = item.amount;
  document.getElementById('rfDate').value = item.date;
  document.getElementById('rfMaturity').value = item.maturityDate || '';
  document.getElementById('rfRateType').value = item.rateType;
  document.getElementById('rfRateValue').value = item.rateValue;
  document.getElementById('rfCapLimit').value = item.capLimit || '';
  document.getElementById('rfExcessRate').value = item.excessRate ?? '';
  document.getElementById('rfTaxFree').checked = Boolean(item.taxFree);
  updateFixedRateLabel();
  openModal('fixedModal');
};

window.deleteFixed = function (id) {
  if (!confirm('Excluir este ativo de Renda Fixa?')) return;
  state.fixedIncome = state.fixedIncome.filter((f) => f.id !== id);
  saveState();
  render();
  showToast('Ativo removido.');
};

window.deleteDivEvent = function (id) {
  state.dividendEvents = state.dividendEvents.filter((ev) => ev.id !== id);
  saveState();
  render();
  showToast('Evento removido.');
};

// Eventos
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.hidden = true;
  });
});

function openNewOp() {
  document.getElementById('opForm').reset();
  document.getElementById('opDate').value = new Date().toISOString().slice(0, 10);
  openModal('opModal');
  setTimeout(() => document.getElementById('opTicker').focus(), 50);
}

document.getElementById('btnNewOp').addEventListener('click', openNewOp);
document.getElementById('btnEmptyAdd').addEventListener('click', openNewOp);
document.getElementById('btnRefresh').addEventListener('click', refreshQuotes);

document.getElementById('opForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const ticker = document.getElementById('opTicker').value.trim().toUpperCase();
  const type = document.getElementById('opType').value;
  const category = document.getElementById('opCategory').value;
  const date = document.getElementById('opDate').value;
  const qty = parseFloat(document.getElementById('opQty').value);
  const price = parseFloat(document.getElementById('opPrice').value);
  const divVal = parseFloat(document.getElementById('opDiv').value);
  const note = document.getElementById('opNote').value.trim();

  if (!ticker || isNaN(qty) || qty <= 0 || isNaN(price) || price <= 0) return;

  state.operations.push({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    ticker,
    type,
    category,
    date,
    qty,
    price,
    note
  });

  if (!isNaN(divVal) && divVal >= 0 && document.getElementById('opDiv').value !== '') {
    state.dividends[ticker] = divVal;
  }

  saveState();
  closeModal('opModal');
  render();
  showToast(`${type === 'buy' ? 'Compra' : 'Venda'} de ${ticker} registrada!`);
});

document.getElementById('editAssetForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const ticker = document.getElementById('editTicker').value;
  const priceInput = document.getElementById('editCurrentPrice').value;
  const divInput = document.getElementById('editDivMonthly').value;

  if (priceInput !== '') {
    const price = parseFloat(priceInput);
    if (!isNaN(price) && price > 0) {
      state.quotes[ticker] = { price, updatedAt: new Date().toISOString() };
    }
  }

  if (divInput !== '') {
    const div = parseFloat(divInput);
    if (!isNaN(div) && div >= 0) {
      state.dividends[ticker] = div;
    }
  }

  saveState();
  closeModal('editAssetModal');
  render();
  showToast(`${ticker} atualizado.`);
});

document.getElementById('btnSettings').addEventListener('click', () => {
  document.getElementById('brapiToken').value = state.brapiToken || '';
  openModal('settingsModal');
});

document.getElementById('settingsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  state.brapiToken = document.getElementById('brapiToken').value.trim();
  saveState();
  closeModal('settingsModal');
  showToast('Token salvo!');
});

// Exportar / Importar JSON
document.getElementById('btnExport').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `meus-investimentos-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup exportado!');
});

document.getElementById('btnImport').addEventListener('click', () => {
  document.getElementById('importFile').click();
});

// Importar extrato B3 (.xlsx, .xls, .csv)
document.getElementById('btnImportB3').addEventListener('click', () => {
  document.getElementById('importB3File').click();
});

function normalizeHeader(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function parseBRLNumber(val) {
  if (typeof val === 'number') return val;
  if (val == null) return NaN;
  const s = String(val).replace(/R\$/gi, '').replace(/\s+/g, '');
  if (!s) return NaN;
  // Formato BR (1.234,56 ou 36,50) vs US (1234.56)
  if (s.includes(',')) {
    return parseFloat(s.replace(/\./g, '').replace(',', '.'));
  }
  return parseFloat(s);
}

function parseB3Date(val) {
  if (val == null || val === '') return null;
  if (typeof val === 'number') {
    // Serial de data do Excel
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

function cleanB3Ticker(raw) {
  const s = String(raw || '').trim().toUpperCase().split(/\s+/)[0];
  // Remove sufixo F de mercado fracionário (ex: PETR4F -> PETR4)
  if (/^[A-Z]{4}\d{1,2}F$/.test(s)) return s.slice(0, -1);
  return s;
}

function inferCategory(ticker) {
  if (/11$/.test(ticker)) return 'FII';
  if (/(32|33|34|35|39)$/.test(ticker)) return 'BDR';
  return 'Ação';
}

function parseCSVText(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const delim = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
  const rows = lines.map((line) =>
    line.split(delim).map((cell) => cell.trim().replace(/^"|"$/g, ''))
  );
  const headers = rows[0];
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = r[i] ?? ''; });
    return obj;
  });
}

function findColumn(headers, candidates) {
  const norm = headers.map((h) => ({ raw: h, n: normalizeHeader(h) }));
  for (const c of candidates) {
    const hit = norm.find((h) => h.n.includes(c));
    if (hit) return hit.raw;
  }
  return null;
}

document.getElementById('importB3File').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  try {
    let rows = [];
    const name = file.name.toLowerCase();

    if (name.endsWith('.csv')) {
      const text = await file.text();
      rows = parseCSVText(text);
    } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      if (typeof XLSX === 'undefined') {
        showToast('Sem internet para carregar o leitor de Excel. Exporte como .csv ou conecte à internet.');
        return;
      }
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
    } else {
      showToast('Formato não suportado. Use .xlsx, .xls ou .csv.');
      return;
    }

    if (!rows.length) {
      showToast('Arquivo vazio ou sem operações.');
      return;
    }

    const headers = Object.keys(rows[0]);
    const colDate = findColumn(headers, ['data do negocio', 'data negocio', 'data']);
    const colType = findColumn(headers, ['tipo de movimentacao', 'movimentacao', 'tipo', 'c/v']);
    const colTicker = findColumn(headers, ['codigo de negociacao', 'codigo', 'ticker', 'ativo', 'produto']);
    const colQty = findColumn(headers, ['quantidade', 'qtd']);
    const colPrice = findColumn(headers, ['preco', 'valor unit']);
    const colInst = findColumn(headers, ['instituicao', 'corretora']);

    if (!colDate || !colTicker || !colQty || !colPrice) {
      showToast('Não reconheci as colunas do arquivo da B3.');
      return;
    }

    const existingKeys = new Set(
      state.operations.map((o) => `${o.date}|${o.type}|${o.ticker}|${o.qty}|${Number(o.price).toFixed(4)}`)
    );

    let added = 0;
    let skipped = 0;

    for (const r of rows) {
      const date = parseB3Date(r[colDate]);
      const ticker = cleanB3Ticker(r[colTicker]);
      const qty = parseBRLNumber(r[colQty]);
      const price = parseBRLNumber(r[colPrice]);
      const rawType = normalizeHeader(colType ? r[colType] : 'compra');

      if (!date || !ticker || isNaN(qty) || qty <= 0 || isNaN(price) || price <= 0) {
        continue;
      }

      const type = rawType.startsWith('v') || rawType.includes('venda') ? 'sell' : 'buy';
      const key = `${date}|${type}|${ticker}|${qty}|${price.toFixed(4)}`;

      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }

      existingKeys.add(key);
      state.operations.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        ticker,
        type,
        category: inferCategory(ticker),
        date,
        qty,
        price,
        note: colInst && r[colInst] ? String(r[colInst]).trim() : 'Importado B3'
      });
      added++;
    }

    if (added > 0) {
      saveState();
      render();
      showToast(`${added} operação(ões) importada(s)!${skipped > 0 ? ` (${skipped} duplicada(s) ignorada(s))` : ''}`);
    } else if (skipped > 0) {
      showToast(`Todas as ${skipped} operações já estavam cadastradas.`);
    } else {
      showToast('Nenhuma operação válida encontrada no arquivo.');
    }
  } catch {
    showToast('Erro ao ler o arquivo da B3.');
  } finally {
    e.target.value = '';
  }
});

document.getElementById('importFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!Array.isArray(imported.operations)) throw new Error();
      state = { ...defaultState(), ...imported };
      saveState();
      render();
      showToast('Backup importado com sucesso!');
    } catch {
      showToast('Arquivo JSON inválido.');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

// Renda Fixa Modal
function updateFixedRateLabel() {
  const t = document.getElementById('rfRateType').value;
  const lbl = document.getElementById('rfRateLabel');
  if (t === 'cdi') lbl.textContent = 'Taxa (% do CDI)';
  else if (t === 'selic') lbl.textContent = 'Taxa (% da Selic)';
  else if (t === 'ipca') lbl.textContent = 'Taxa fixa além do IPCA (% a.a.)';
  else lbl.textContent = 'Taxa Prefixada (% ao ano)';
}

function openNewFixed() {
  document.getElementById('fixedForm').reset();
  document.getElementById('rfId').value = '';
  document.getElementById('fixedModalTitle').textContent = 'Nova Renda Fixa / Cofrinho';
  document.getElementById('rfDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('rfRateValue').value = '100';
  updateFixedRateLabel();
  openModal('fixedModal');
  setTimeout(() => document.getElementById('rfName').focus(), 50);
}

document.getElementById('btnNewFixed').addEventListener('click', openNewFixed);
document.getElementById('btnEmptyFixed').addEventListener('click', openNewFixed);
document.getElementById('rfRateType').addEventListener('change', updateFixedRateLabel);

document.getElementById('fixedForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('rfId').value;
  const payload = {
    id: id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
    name: document.getElementById('rfName').value.trim(),
    institution: document.getElementById('rfInst').value.trim(),
    amount: parseFloat(document.getElementById('rfAmount').value),
    date: document.getElementById('rfDate').value,
    maturityDate: document.getElementById('rfMaturity').value || '',
    rateType: document.getElementById('rfRateType').value,
    rateValue: parseFloat(document.getElementById('rfRateValue').value),
    capLimit: document.getElementById('rfCapLimit').value !== '' ? parseFloat(document.getElementById('rfCapLimit').value) : '',
    excessRate: document.getElementById('rfExcessRate').value !== '' ? parseFloat(document.getElementById('rfExcessRate').value) : '',
    taxFree: document.getElementById('rfTaxFree').checked
  };

  if (!payload.name || isNaN(payload.amount) || payload.amount <= 0 || isNaN(payload.rateValue)) return;

  if (id) {
    const idx = state.fixedIncome.findIndex((f) => f.id === id);
    if (idx >= 0) {
      payload.movements = state.fixedIncome[idx].movements || [];
      state.fixedIncome[idx] = payload;
    }
  } else {
    payload.movements = [];
    state.fixedIncome.push(payload);
  }

  saveState();
  closeModal('fixedModal');
  render();
  refreshBCBHistory();
  showToast('Renda Fixa salva! Calculando CDI diário...');
});

// Registrar dividendo recebido manualmente
document.getElementById('btnNewDivEvent').addEventListener('click', () => {
  document.getElementById('divEventForm').reset();
  document.getElementById('evDate').value = new Date().toISOString().slice(0, 10);
  openModal('divEventModal');
  setTimeout(() => document.getElementById('evTicker').focus(), 50);
});

document.getElementById('divEventForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const ticker = cleanB3Ticker(document.getElementById('evTicker').value);
  const date = document.getElementById('evDate').value;
  const eventType = document.getElementById('evType').value;
  const amount = parseFloat(document.getElementById('evAmount').value);
  if (!ticker || !date || isNaN(amount) || amount <= 0) return;

  state.dividendEvents.push({
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    date,
    ticker,
    eventType,
    amount
  });

  saveState();
  closeModal('divEventModal');
  render();
  showToast(`${eventType} de ${ticker} registrado!`);
});

// Importar Eventos / Movimentação da B3 (Dividendos, JCP, Rendimentos)
document.getElementById('btnImportB3Div').addEventListener('click', () => {
  document.getElementById('importB3DivFile').click();
});

document.getElementById('importB3DivFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  try {
    let rows = [];
    const name = file.name.toLowerCase();

    if (name.endsWith('.csv')) {
      rows = parseCSVText(await file.text());
    } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      if (typeof XLSX === 'undefined') {
        showToast('Sem internet para ler Excel. Exporte como .csv ou conecte à internet.');
        return;
      }
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    } else {
      showToast('Use .xlsx, .xls ou .csv.');
      return;
    }

    if (!rows.length) {
      showToast('Arquivo vazio.');
      return;
    }

    const headers = Object.keys(rows[0]);
    const colDate = findColumn(headers, ['pagamento', 'previsao de pagamento', 'data']);
    const colTicker = findColumn(headers, ['produto', 'codigo', 'ativo', 'ticker']);
    const colEvent = findColumn(headers, ['tipo de evento', 'evento', 'movimentacao']);
    const colVal = findColumn(headers, ['valor liquido', 'valor da operacao', 'valor']);

    if (!colDate || !colTicker || !colVal) {
      showToast('Não reconheci as colunas de Eventos/Movimentação da B3.');
      return;
    }

    const existing = new Set(
      state.dividendEvents.map((ev) => `${ev.date}|${ev.ticker}|${ev.eventType}|${Number(ev.amount).toFixed(2)}`)
    );

    const allowedKeywords = ['dividendo', 'juros sobre capital', 'jcp', 'rendimento', 'provento', 'credito', 'juros'];
    let added = 0;
    let skipped = 0;

    for (const r of rows) {
      const evTypeRaw = colEvent ? String(r[colEvent] || '').trim() : 'Dividendo';
      const evNorm = normalizeHeader(evTypeRaw);
      if (colEvent && !allowedKeywords.some((k) => evNorm.includes(k))) continue;

      const date = parseB3Date(r[colDate]);
      const ticker = cleanB3Ticker(r[colTicker]);
      const amount = parseBRLNumber(r[colVal]);

      if (!date || !ticker || isNaN(amount) || amount <= 0) continue;

      const key = `${date}|${ticker}|${evTypeRaw}|${amount.toFixed(2)}`;
      if (existing.has(key)) {
        skipped++;
        continue;
      }

      existing.add(key);
      state.dividendEvents.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        date,
        ticker,
        eventType: evTypeRaw || 'Provento',
        amount
      });
      added++;
    }

    if (added > 0) {
      saveState();
      render();
      showToast(`${added} provento(s) importado(s)!${skipped > 0 ? ` (${skipped} duplicado(s))` : ''}`);
    } else if (skipped > 0) {
      showToast(`Todos os ${skipped} proventos já estavam importados.`);
    } else {
      showToast('Nenhum dividendo/JCP/rendimento encontrado nesse arquivo.');
    }
  } catch {
    showToast('Erro ao ler arquivo de Eventos/Movimentação.');
  } finally {
    e.target.value = '';
  }
});

// Filtros da aba Histórico
document.getElementById('historyFilterTicker').addEventListener('change', renderHistoryTable);
document.getElementById('historyFilterType').addEventListener('change', renderHistoryTable);
document.getElementById('btnClearHistoryFilter').addEventListener('click', () => {
  document.getElementById('historyFilterTicker').value = '';
  document.getElementById('historyFilterType').value = '';
  renderHistoryTable();
});

// Movimentações (Aportes e Resgates) de Renda Fixa / Cofrinho
function renderRfMovements(itemId) {
  const item = state.fixedIncome.find((f) => f.id === itemId);
  if (!item) return;
  const tbody = document.getElementById('rfMovBody');
  const empty = document.getElementById('rfMovEmpty');
  const list = Array.isArray(item.movements)
    ? [...item.movements].sort((a, b) => b.date.localeCompare(a.date))
    : [];

  if (list.length === 0) {
    tbody.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  tbody.innerHTML = list
    .map((m) => {
      const isDep = m.type === 'deposit';
      return `
        <tr>
          <td>${fmtDate(m.date)}</td>
          <td><span class="tag ${isDep ? 'tag-buy' : 'tag-sell'}">${isDep ? 'Aporte' : 'Resgate'}</span></td>
          <td class="num ${isDep ? 'pos' : 'neg'}"><strong>${isDep ? '+' : '-'}${fmtBRL(m.amount)}</strong></td>
          <td class="sub-val" style="display:table-cell">${m.note || '-'}</td>
          <td class="num">
            <button class="btn btn-danger btn-sm" onclick="deleteRfMovement('${itemId}','${m.id}')">Excluir</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

window.openRfMovements = function (itemId) {
  const item = state.fixedIncome.find((f) => f.id === itemId);
  if (!item) return;
  document.getElementById('rfMovTitle').textContent = `Movimentações • ${item.name}`;
  document.getElementById('rfMovForm').reset();
  document.getElementById('rfMovItemId').value = itemId;
  document.getElementById('rfMovDate').value = new Date().toISOString().slice(0, 10);
  renderRfMovements(itemId);
  openModal('rfMovModal');
};

window.deleteRfMovement = function (itemId, movId) {
  const item = state.fixedIncome.find((f) => f.id === itemId);
  if (!item || !Array.isArray(item.movements)) return;
  item.movements = item.movements.filter((m) => m.id !== movId);
  saveState();
  renderRfMovements(itemId);
  render();
  showToast('Movimentação removida.');
};

document.getElementById('rfMovForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const itemId = document.getElementById('rfMovItemId').value;
  const item = state.fixedIncome.find((f) => f.id === itemId);
  if (!item) return;

  const amount = parseFloat(document.getElementById('rfMovAmount').value);
  const date = document.getElementById('rfMovDate').value;
  const type = document.getElementById('rfMovType').value;
  const note = document.getElementById('rfMovNote').value.trim();

  if (!date || isNaN(amount) || amount <= 0) return;
  if (!Array.isArray(item.movements)) item.movements = [];

  item.movements.push({
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    date,
    type,
    amount,
    note
  });

  saveState();
  document.getElementById('rfMovAmount').value = '';
  document.getElementById('rfMovNote').value = '';
  renderRfMovements(itemId);
  render();
  showToast(`${type === 'deposit' ? 'Aporte' : 'Resgate'} registrado!`);
});

// ============================================================
// Google Drive Sync (OAuth 2.0 • escopo mínimo drive.file)
// ============================================================
const GOOGLE_CLIENT_ID = '939138295180-2blt8d18q0d664u1375ddffeub38ao1u.apps.googleusercontent.com';
const DRIVE_FOLDER_ID = '16Y1UsTR141y5Spj1MM11GyfJGp6LuOrQ';
const DRIVE_FILE_NAME = 'meus-investimentos-save.json';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const DRIVE_TOKEN_KEY = 'meus_inv_drive_token';
const DRIVE_EXP_KEY = 'meus_inv_drive_exp';

let driveTokenClient = null;
let driveAccessToken = null;
let driveFileId = null;

// Restaura sessão ativa do Drive se ainda estiver dentro da validade (~1h)
(function restoreDriveSession() {
  try {
    const t = sessionStorage.getItem(DRIVE_TOKEN_KEY);
    const exp = Number(sessionStorage.getItem(DRIVE_EXP_KEY) || 0);
    if (t && exp > Date.now() + 30000) {
      driveAccessToken = t;
    } else {
      sessionStorage.removeItem(DRIVE_TOKEN_KEY);
      sessionStorage.removeItem(DRIVE_EXP_KEY);
    }
  } catch {
    // ignora se sessionStorage indisponível
  }
})();

function saveDriveSession(token, expiresInSec) {
  driveAccessToken = token;
  try {
    sessionStorage.setItem(DRIVE_TOKEN_KEY, token);
    sessionStorage.setItem(DRIVE_EXP_KEY, String(Date.now() + (Number(expiresInSec || 3600) * 1000)));
  } catch {
    // ignora
  }
}

function clearDriveSession() {
  driveAccessToken = null;
  try {
    sessionStorage.removeItem(DRIVE_TOKEN_KEY);
    sessionStorage.removeItem(DRIVE_EXP_KEY);
  } catch {
    // ignora
  }
}

function setDriveConnectedUI(connected) {
  const btnConn = document.getElementById('btnDriveConnect');
  const btnSave = document.getElementById('btnDriveSave');
  const btnLoad = document.getElementById('btnDriveLoad');
  if (!btnConn) return;
  btnConn.classList.toggle('connected', connected);
  btnConn.querySelector('span:last-child').textContent = connected ? 'Drive ON' : 'Google Drive';
  btnSave.hidden = !connected;
  btnLoad.hidden = !connected;
}

if (driveAccessToken) {
  setDriveConnectedUI(true);
}

function ensureDriveAuth(callback) {
  if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2) {
    showToast('Aguarde um segundo e tente novamente (carregando Google...).');
    return;
  }
  const onResp = (resp) => {
    if (resp.error) {
      showToast('Falha ao conectar no Google Drive.');
      return;
    }
    saveDriveSession(resp.access_token, resp.expires_in);
    setDriveConnectedUI(true);
    if (callback) callback();
  };
  if (!driveTokenClient) {
    driveTokenClient = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: onResp
    });
  } else {
    driveTokenClient.callback = onResp;
  }
  driveTokenClient.requestAccessToken({ prompt: '' });
}

async function findDriveSaveFile() {
  const q = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`, {
    headers: { Authorization: `Bearer ${driveAccessToken}` }
  });
  if (res.status === 401) {
    clearDriveSession();
    setDriveConnectedUI(false);
    throw new Error('AUTH');
  }
  if (!res.ok) throw new Error('LIST');
  const data = await res.json();
  if (data.files && data.files.length > 0) {
    driveFileId = data.files[0].id;
    return data.files[0];
  }
  return null;
}

async function saveToDrive() {
  if (!driveAccessToken) {
    ensureDriveAuth(saveToDrive);
    return;
  }
  try {
    showToast('Salvando no Google Drive...');
    if (!driveFileId) await findDriveSaveFile();

    const jsonContent = JSON.stringify(state, null, 2);

    if (driveFileId) {
      const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${driveFileId}?uploadType=media`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${driveAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: jsonContent
      });
      if (!res.ok) throw new Error('PATCH');
      showToast('Carteira salva no Google Drive!');
      return;
    }

    const createMultipart = async (useFolder) => {
      const meta = {
        name: DRIVE_FILE_NAME,
        mimeType: 'application/json',
        ...(useFolder ? { parents: [DRIVE_FOLDER_ID] } : {})
      };
      const boundary = '-------meusInvestimentosBoundary';
      const body =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(meta)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
        `${jsonContent}\r\n--${boundary}--`;

      return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driveAccessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body
      });
    };

    let res = await createMultipart(true);
    if (res.status === 403 || res.status === 404) {
      res = await createMultipart(false);
    }
    if (!res.ok) throw new Error('CREATE');
    const created = await res.json();
    driveFileId = created.id;
    showToast('Backup criado e salvo no Google Drive!');
  } catch (err) {
    if (err.message === 'AUTH') {
      showToast('Sessão do Drive expirou. Clique em Google Drive para reconectar.');
    } else {
      showToast('Erro ao salvar no Google Drive.');
    }
  }
}

async function loadFromDrive(autoCheck = false) {
  if (!driveAccessToken) {
    ensureDriveAuth(() => loadFromDrive(autoCheck));
    return;
  }
  try {
    const file = await findDriveSaveFile();
    if (!file) {
      showToast(autoCheck ? 'Drive conectado! Clique em "Salvar Drive" para criar seu primeiro save.' : 'Nenhum save encontrado no Google Drive ainda.');
      return;
    }

    const hasLocalData = state.operations.length > 0 || state.fixedIncome.length > 0 || state.dividendEvents.length > 0;
    if (autoCheck && hasLocalData) {
      if (!confirm('Encontrei um save no Google Drive. Deseja carregar e substituir os dados locais atuais?')) {
        showToast('Drive conectado! Mantidos os dados locais.');
        return;
      }
    }

    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
      headers: { Authorization: `Bearer ${driveAccessToken}` }
    });
    if (!res.ok) throw new Error('DOWNLOAD');
    const imported = await res.json();
    if (!Array.isArray(imported.operations)) throw new Error('INVALID');

    state = { ...defaultState(), ...imported };
    saveState();
    render();
    showToast('Carteira carregada do Google Drive!');
  } catch (err) {
    if (err.message === 'AUTH') {
      showToast('Sessão do Drive expirou. Reconecte.');
    } else {
      showToast('Erro ao carregar do Google Drive.');
    }
  }
}

document.getElementById('btnDriveConnect').addEventListener('click', () => {
  ensureDriveAuth(() => loadFromDrive(true));
});
document.getElementById('btnDriveSave').addEventListener('click', saveToDrive);
document.getElementById('btnDriveLoad').addEventListener('click', () => loadFromDrive(false));

// Inicialização
render();

// Atualiza Selic/CDI do Banco Central automaticamente se nunca buscou ou passou de 6h
const lastRateSync = state.rates.updatedAt ? new Date(state.rates.updatedAt).getTime() : 0;
const lastHistSync = (state.bcbHistory && state.bcbHistory.updatedAt) ? new Date(state.bcbHistory.updatedAt).getTime() : 0;
if (Date.now() - lastRateSync > 6 * 3600 * 1000) {
  refreshBCBRates(true);
} else if (state.fixedIncome.length > 0 && Date.now() - lastHistSync > 6 * 3600 * 1000) {
  refreshBCBHistory();
}
