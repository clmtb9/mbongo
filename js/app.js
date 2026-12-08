import {
  clearAllSources,
  deleteSource,
  exportBackupJSON,
  getAllSources,
  importBackupJSON,
  loadPrefs,
  savePrefs,
  saveSource,
} from "./store.js";
import { hashBuffer, parseBankCSV } from "./csv.js";
import {
  buildDataset,
  computeForecast,
  computeSummary,
  DEFAULT_EXPENSE_RULES,
  DEFAULT_INCOME_RULES,
  detectUnusualExpenses,
  fmtAmount,
  fmtMonthLabel,
  monthlySeries,
} from "./engine.js";

// Icônes SVG inline LaRuche (stroke="currentColor", stroke-width="2", round)
const ICONS = {
  home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
  list: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>',
  repeat: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
  settings: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  eye: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/></svg>',
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  in: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>',
  out: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>',
  upload: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  chevron: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
};

function isStandalonePWA() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

async function triggerPWAInstall() {
  const promptEvt = window.__deferredInstallPrompt;
  if (!promptEvt) {
    toast("Utilisez le menu Chrome ⋮ → Ajouter à l'écran d'accueil");
    return;
  }
  promptEvt.prompt();
  const choice = await promptEvt.userChoice.catch(() => null);
  window.__deferredInstallPrompt = null;
  updateInstallUI();
  if (choice && choice.outcome === "accepted") {
    toast("Installation de Mbongo lancée");
  }
}

function updateInstallUI() {
  const headerBtn = document.getElementById("btn-install");
  if (headerBtn) {
    const canInstall = !!window.__deferredInstallPrompt && !isStandalonePWA();
    headerBtn.hidden = !canInstall;
  }
  if (state.tab === "settings") {
    render();
  }
}

const state = {
  tab: "overview",
  sources: [],
  prefs: loadPrefs(),
  dataset: { txs: [], subscriptions: [], allMonths: [] },
  selectedMonth: "ALL",
  searchQuery: "",
  flowFilter: "ALL",
  categoryFilter: "ALL",
  subsSubTab: "list",
  simInclHousing: false,
  simChecked: new Set(),
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function openModal() {
  document.getElementById("modal-backdrop").classList.add("open");
  document.documentElement.classList.add("modal-open");
  document.body.classList.add("modal-open");
}

function closeModal() {
  document.getElementById("modal-backdrop").classList.remove("open");
  document.documentElement.classList.remove("modal-open");
  document.body.classList.remove("modal-open");
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function applyThemeAttr() {
  const t = state.prefs.theme || "auto";
  if (t === "light" || t === "dark") {
    document.documentElement.setAttribute("data-theme", t);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
  const btn = document.getElementById("btn-theme");
  const isLight = t === "light" || (t === "auto" && window.matchMedia("(prefers-color-scheme: light)").matches);
  btn.innerHTML = isLight ? ICONS.moon : ICONS.sun;
  btn.title = `Thème : ${t === "auto" ? "Auto" : t === "light" ? "Clair" : "Sombre"}`;

  const fav = document.getElementById("app-favicon");
  if (fav) {
    fav.href = isLight ? "./icons/icon-light-48x48.png" : "./icons/icon-dark-48x48.png";
  }
}

function updateHeader() {
  const n = state.sources.length;
  const dot = document.getElementById("status-dot");
  const txt = document.getElementById("status-text");
  dot.className = `lr-dot ${n > 0 ? "ok" : "bad"}`;
  txt.textContent = n > 0 ? `${n} CSV` : "Aucune donnée";

  const privBtn = document.getElementById("btn-private");
  const isPriv = !!state.prefs.private;
  privBtn.innerHTML = isPriv ? ICONS.eyeOff : ICONS.eye;
  privBtn.className = `btn btn-icon ${isPriv ? "btn-primary" : "btn-ghost"}`;
}

function rebuild() {
  state.dataset = buildDataset(state.sources, state.prefs);
  const months = state.dataset.allMonths;
  if (state.selectedMonth !== "ALL" && !months.includes(state.selectedMonth)) {
    state.selectedMonth = months.length ? months[months.length - 1] : "ALL";
  } else if (state.selectedMonth === "ALL" && months.length && !state._userPickedAll) {
    state.selectedMonth = months[months.length - 1];
  }
  updateHeader();
  render();
}

async function handleFiles(fileList) {
  let added = 0;
  for (const file of fileList) {
    try {
      const buf = await file.arrayBuffer();
      const id = await hashBuffer(buf);
      const { rows } = parseBankCSV(buf, file.name);
      await saveSource({
        id,
        name: file.name,
        importedAt: new Date().toISOString(),
        rows,
      });
      added++;
    } catch (err) {
      if (err.needsMapping && err.headers?.length >= 2) {
        const buf = await file.arrayBuffer();
        const id = await hashBuffer(buf);
        openMappingModal(buf, id, file.name, err.headers, err.guess);
      } else {
        toast(err.message || `Erreur sur ${file.name}`);
      }
    }
  }
  if (added > 0) {
    state.sources = await getAllSources();
    state._userPickedAll = false;
    rebuild();
    toast(`${added} fichier${added > 1 ? "s" : ""} importé${added > 1 ? "s" : ""}`);
  }
}

function openMappingModal(buffer, id, fileName, headers, guess) {
  const opts = headers.map((h, i) => `<option value="${i}">${esc(h || `Colonne ${i + 1}`)}</option>`).join("");
  const optNone = `<option value="-1">(aucune)</option>${opts}`;

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Associer les colonnes</h2>
      <div style="font-weight:700;margin-top:4px;">${esc(fileName)}</div>
      <small>Choisissez les colonnes de votre relevé bancaire.</small>
    </div>
    <div>
      <small>Colonne Date</small>
      <select id="map-date">${opts}</select>
    </div>
    <div>
      <small>Colonne Libellé</small>
      <select id="map-label">${opts}</select>
    </div>
    <div>
      <small>Colonne Montant (si unique)</small>
      <select id="map-amount">${optNone}</select>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div>
        <small>Débit (sinon)</small>
        <select id="map-debit">${optNone}</select>
      </div>
      <div>
        <small>Crédit (sinon)</small>
        <select id="map-credit">${optNone}</select>
      </div>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="map-cancel">Annuler</button>
      <button class="btn btn-primary" id="map-import">Importer</button>
    </div>
  `;

  document.getElementById("map-date").value = String(guess.dateIdx ?? 0);
  document.getElementById("map-label").value = String(guess.labelIdx ?? 1);
  document.getElementById("map-amount").value = String(guess.amountIdx ?? -1);
  document.getElementById("map-debit").value = String(guess.debitIdx ?? -1);
  document.getElementById("map-credit").value = String(guess.creditIdx ?? -1);

  openModal();

  document.getElementById("map-cancel").onclick = closeModal;
  document.getElementById("map-import").onclick = async () => {
    const amountIdx = Number(document.getElementById("map-amount").value);
    const debitIdx = Number(document.getElementById("map-debit").value);
    const creditIdx = Number(document.getElementById("map-credit").value);
    const custom = {
      dateIdx: Number(document.getElementById("map-date").value),
      labelIdx: Number(document.getElementById("map-label").value),
      amountIdx,
      debitIdx,
      creditIdx,
      bankCatIdx: guess.bankCatIdx ?? -1,
      refIdx: guess.refIdx ?? -1,
      split: amountIdx < 0 && (debitIdx >= 0 || creditIdx >= 0),
    };
    try {
      const { rows } = parseBankCSV(buffer, fileName, custom);
      await saveSource({ id, name: fileName, importedAt: new Date().toISOString(), rows });
      closeModal();
      state.sources = await getAllSources();
      state._userPickedAll = false;
      rebuild();
      toast(`${fileName} importé (${rows.length} opérations)`);
    } catch (err) {
      toast(err.message || "Colonnes invalides");
    }
  };
}

function renderPeriodBar() {
  const months = state.dataset.allMonths;
  if (!months.length) return "";
  const recent = months.slice(-6).reverse();
  return `
    <div class="lr-period-bar" id="period-bar">
      ${recent
        .map(
          (m) =>
            `<button class="lr-chip ${state.selectedMonth === m ? "active" : ""}" data-month="${m}">${esc(
              fmtMonthLabel(m)
            )}</button>`
        )
        .join("")}
      <button class="lr-chip ${state.selectedMonth === "ALL" ? "active" : ""}" data-month="ALL">Tout</button>
    </div>
  `;
}

function renderMonthlySVG(series, isPriv) {
  if (!series.length) return "";
  const maxVal = Math.max(1, ...series.flatMap((d) => [d.inc, d.exp]));
  const w = 100 / series.length;
  return `
    <div class="lr-card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <small>Revenus vs Dépenses (${series.length} derniers mois)</small>
        <small><span class="ok">●</span> Entrées &nbsp; <span class="bad">●</span> Sorties</small>
      </div>
      <div style="display:grid;grid-template-columns:repeat(${series.length},1fr);gap:8px;align-items:end;height:110px;">
        ${series
          .map((d) => {
            const hInc = Math.round((d.inc / maxVal) * 82);
            const hExp = Math.round((d.exp / maxVal) * 82);
            return `
              <div style="display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end;" title="${esc(
                fmtMonthLabel(d.month)
              )} : ${isPriv ? "•••" : fmtAmount(d.inc)} / ${isPriv ? "•••" : fmtAmount(-d.exp)}">
                <div style="display:flex;align-items:flex-end;gap:3px;height:84px;">
                  <div style="width:10px;height:${hInc}px;background:var(--ok);border-radius:4px;"></div>
                  <div style="width:10px;height:${hExp}px;background:var(--bad);border-radius:4px;"></div>
                </div>
                <small style="font-size:0.72rem;">${esc(fmtMonthLabel(d.month).split(" ")[0])}</small>
              </div>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function renderOverview() {
  if (!state.dataset.txs.length) {
    return `
      <section class="lr-section">
        <h2>Importer vos relevés</h2>
        <div class="lr-dropzone" id="empty-dropzone" role="button" tabindex="0">
          ${ICONS.upload}
          <div style="font-weight:600;">Déposer ou choisir un CSV bancaire</div>
          <small>100 % local sur votre appareil · Aucun serveur</small>
          <input type="file" accept="*/*" multiple id="empty-file-input" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;" />
        </div>
      </section>
    `;
  }

  const isPriv = !!state.prefs.private;
  const s = computeSummary(state.dataset.txs, state.selectedMonth);
  const rtlCls = s.remainingToLive > 0 ? "ok" : s.remainingToLive < 0 ? "bad" : "";
  const rateTxt = s.savingsRate !== null ? `${s.savingsRate.toFixed(0)} %` : "—";
  const budgets = state.prefs.budgets || {};

  const upcomingSubs = state.dataset.subscriptions.filter((s) => s.active).slice(0, 4);
  const series = monthlySeries(state.dataset.txs);
  const latestMonth = state.dataset.allMonths[state.dataset.allMonths.length - 1];
  const selIdx = state.dataset.allMonths.indexOf(state.selectedMonth);
  const prevMonth = state.selectedMonth !== "ALL" && selIdx > 0 ? state.dataset.allMonths[selIdx - 1] : null;
  const prevSummary = prevMonth ? computeSummary(state.dataset.txs, prevMonth) : null;
  const prevCatMap = prevSummary ? new Map(prevSummary.categories.map((c) => [c.name, c.total])) : null;
  const expDeltaPct =
    prevSummary && prevSummary.totalExp > 0
      ? ((s.totalExp / prevSummary.totalExp) - 1) * 100
      : null;

  const forecast = state.selectedMonth === latestMonth
    ? computeForecast(state.dataset.txs, state.dataset.subscriptions, latestMonth)
    : null;
  const unusual = detectUnusualExpenses(state.dataset.txs, state.selectedMonth);

  return `
    ${renderPeriodBar()}

    <section class="lr-section">
      <div class="lr-card-hero ${rtlCls ? rtlCls + "-ring" : ""}">
        <h2>Reste à vivre</h2>
        <div class="lr-hero-val ${rtlCls}">${esc(fmtAmount(s.remainingToLive, isPriv, true))}</div>
        <small class="tnum">Revenus <span class="ok">${esc(fmtAmount(s.totalInc, isPriv))}</span> · Solde <span class="${
    s.balance >= 0 ? "ok" : "bad"
  }">${esc(fmtAmount(s.balance, isPriv, true))}</span> · Épargne ${esc(rateTxt)}</small>
      </div>

      ${
        forecast
          ? `<details class="banner" style="display:block;cursor:pointer;">
              <summary style="display:flex;justify-content:space-between;align-items:center;list-style:none;font-size:0.84rem;color:var(--muted);">
                <span>Prévision fin de mois (${esc(fmtMonthLabel(forecast.month))})</span>
                <span class="tnum ${forecast.projectedBalance !== null && forecast.projectedBalance < 0 ? "bad" : ""}" style="font-weight:600;color:var(--text);">
                  ${
                    forecast.projectedBalance !== null
                      ? esc(fmtAmount(forecast.projectedBalance, isPriv, true))
                      : esc(fmtAmount(forecast.projectedTotal, isPriv))
                  }
                </span>
              </summary>
              <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;justify-content:space-between;"><small>Charges fixes attendues</small><small class="tnum">${esc(fmtAmount(forecast.fixedPending, isPriv))}</small></div>
                <div style="display:flex;justify-content:space-between;"><small>Variables projetées (${esc(fmtAmount(forecast.dailyRate, isPriv))}/j · ${forecast.remaining} j)</small><small class="tnum">${esc(fmtAmount(forecast.varProjected, isPriv))}</small></div>
                <div style="display:flex;justify-content:space-between;"><small style="color:var(--text);font-weight:600;">Total dépenses projeté</small><small class="tnum" style="color:var(--text);font-weight:600;">${esc(fmtAmount(forecast.projectedTotal, isPriv))}</small></div>
              </div>
            </details>`
          : ""
      }

      <div class="lr-grid">
        <div class="lr-card">
          <h2>Dépenses</h2>
          <div class="lr-card-val">${esc(fmtAmount(s.totalExp, isPriv))}</div>
          <small>${s.exp.length} op.${
    expDeltaPct !== null
      ? ` · <span class="${expDeltaPct > 0 ? "bad" : "ok"}">${expDeltaPct >= 0 ? "+" : ""}${expDeltaPct.toFixed(0)} %</span>`
      : ""
  }</small>
        </div>
        <div class="lr-card">
          <h2>Abonnements</h2>
          <div class="lr-card-val">${esc(fmtAmount(s.recurringExp, isPriv))}</div>
          <small>${s.totalExp > 0 ? Math.round((s.recurringExp / s.totalExp) * 100) : 0} % du total</small>
        </div>
        <div class="lr-card">
          <h2>Uniques</h2>
          <div class="lr-card-val">${esc(fmtAmount(s.oneshotExp, isPriv))}</div>
          <small>${s.totalExp > 0 ? Math.round((s.oneshotExp / s.totalExp) * 100) : 0} % du total</small>
        </div>
      </div>
    </section>

    ${
      upcomingSubs.length
        ? `
    <section class="lr-section">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h2>Prochaines échéances</h2>
        <button class="btn btn-ghost" data-goto="subs" style="padding:4px 8px;font-size:0.8rem;">Voir tout</button>
      </div>
      <div class="lr-list">
        ${upcomingSubs
          .map(
            (sub) => `
          <div class="item" data-sub-norm="${esc(sub.norm)}">
            <div class="item-left">
              <span class="item-icon">${ICONS.out}</span>
              <div style="min-width:0;">
                <div class="item-title">${esc(sub.label)}</div>
                <small class="tnum">Prévu le ${esc(sub.nextDate.split("-").reverse().join("/"))}</small>
              </div>
            </div>
            <div class="item-right">
              <div class="item-amount">${esc(fmtAmount(-sub.amount, isPriv))}</div>
              <small>${esc(sub.category)}</small>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    </section>`
        : ""
    }

    <section class="lr-section">
      <h2>Répartition par catégorie</h2>
      <div class="lr-list">
        ${s.categories
          .map((cat) => {
            const b = Number(budgets[cat.name] || 0);
            const ratio = b > 0 ? Math.min(100, (cat.total / b) * 100) : cat.pct;
            const fillCls = b > 0 ? (cat.total > b ? "bad" : "ok") : "";
            const prevTot = prevCatMap ? prevCatMap.get(cat.name) : null;
            const catDelta = prevTot && prevTot > 0 ? ((cat.total / prevTot) - 1) * 100 : null;
            return `
              <div class="lr-card" style="padding:12px 14px;" data-cat-filter="${esc(cat.name)}">
                <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
                  <span style="font-weight:600;">${esc(cat.name)}</span>
                  <span class="tnum" style="font-weight:700;">${esc(fmtAmount(cat.total, isPriv))}</span>
                </div>
                <div style="display:flex;justify-content:space-between;margin-top:2px;">
                  <small>${cat.pct.toFixed(0)} % des dépenses${
                    catDelta !== null
                      ? ` · <span class="${catDelta > 0 ? "bad" : "ok"}">${catDelta >= 0 ? "+" : ""}${catDelta.toFixed(0)} %</span>`
                      : ""
                  }</small>
                  ${b > 0 ? `<small class="tnum">Budget ${esc(fmtAmount(b, isPriv))}</small>` : ""}
                </div>
                <div class="lr-bar-track">
                  <div class="lr-bar-fill ${fillCls}" style="width:${ratio.toFixed(1)}%;"></div>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    </section>

    <section class="lr-section">
      <h2>Évolution mensuelle</h2>
      ${renderMonthlySVG(series, isPriv)}
    </section>

    ${
      unusual.length
        ? `<section class="lr-section">
            <h2>Dépenses inhabituelles</h2>
            <div class="lr-list">
              ${unusual
                .map(
                  (t) => `
                <div class="item" data-tx-id="${esc(t.id)}">
                  <div class="item-left">
                    <span class="item-icon bad">${ICONS.out}</span>
                    <div style="min-width:0;">
                      <div class="item-title">${esc(t.label)}</div>
                      <small>${esc(t.date.split("-").reverse().join("/"))} · ${esc(t.category)}</small>
                    </div>
                  </div>
                  <div class="item-right">
                    <div class="item-amount bad">${esc(fmtAmount(t.amount, isPriv))}</div>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          </section>`
        : ""
    }
  `;
}

function renderTransactions() {
  const isPriv = !!state.prefs.private;
  let pool = state.selectedMonth === "ALL"
    ? state.dataset.txs
    : state.dataset.txs.filter((t) => t.month === state.selectedMonth);

  const allCats = Array.from(new Set(state.dataset.txs.map((t) => t.category))).sort((a, b) =>
    a.localeCompare(b, "fr")
  );

  if (state.flowFilter === "exp") pool = pool.filter((t) => t.flow === "exp");
  else if (state.flowFilter === "inc") pool = pool.filter((t) => t.flow === "inc");
  else if (state.flowFilter === "other") pool = pool.filter((t) => t.category === "Autre");

  if (state.categoryFilter !== "ALL") {
    pool = pool.filter((t) => t.category === state.categoryFilter);
  }

  const q = state.searchQuery.trim().toLowerCase();
  if (q) {
    const qTag = q.startsWith("#") ? q.slice(1) : q;
    pool = pool.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.date.includes(q) ||
        t.amount.toFixed(2).includes(q) ||
        (t.tags && t.tags.some((tg) => tg.toLowerCase().includes(qTag)))
    );
  }

  return `
    ${renderPeriodBar()}
    <section class="lr-section">
      <div style="display:grid;grid-template-columns:1fr;gap:8px;">
        <input type="search" id="tx-search" placeholder="Rechercher (libellé, catégorie, montant…)" value="${esc(
          state.searchQuery
        )}" />
        <button type="button" class="lr-select-btn" id="tx-cat-btn" aria-label="Filtrer par catégorie">
          <span>${state.categoryFilter === "ALL" ? "Toutes les catégories" : esc(state.categoryFilter)}</span>
          ${ICONS.chevron}
        </button>
      </div>
      <div class="lr-period-bar">
        ${[
          ["ALL", "Toutes"],
          ["exp", "Dépenses"],
          ["inc", "Revenus"],
          ["other", "À trier"],
        ]
          .map(
            ([k, lbl]) =>
              `<button class="lr-chip ${state.flowFilter === k ? "active" : ""}" data-flow="${k}">${lbl}</button>`
          )
          .join("")}
      </div>
      <small class="tnum">${pool.length} opération${pool.length > 1 ? "s" : ""}</small>
      <div class="lr-list">
        ${
          pool.length === 0
            ? `<div class="banner"><small>Aucune opération trouvée.</small></div>`
            : pool
                .slice(0, 200)
                .map(
                  (t) => `
                <div class="item" data-tx-id="${esc(t.id)}">
                  <div class="item-left">
                    <span class="item-icon ${t.flow === "inc" ? "in" : ""}">${t.flow === "inc" ? ICONS.in : ICONS.out}</span>
                    <div style="min-width:0;">
                      <div class="item-title">${esc(t.label)}</div>
                      <small>${esc(t.date.split("-").reverse().join("/"))} · ${esc(t.category)}${
                    t.recurring ? " · Récurrent" : ""
                  }</small>
                    </div>
                  </div>
                  <div class="item-right">
                    <div class="item-amount ${t.flow === "inc" ? "ok" : ""}">${esc(
                    fmtAmount(t.amount, isPriv, t.flow === "inc")
                  )}</div>
                  </div>
                </div>
              `
                )
                .join("")
        }
      </div>
      ${
        pool.length
          ? `<button class="btn btn-secondary" id="btn-export-tx-csv" style="margin-top:4px;">Exporter cette sélection (.csv)</button>`
          : ""
      }
    </section>
  `;
}

function renderSubscriptions() {
  const isPriv = !!state.prefs.private;
  const subs = state.dataset.subscriptions;
  const activeSubs = subs.filter((x) => x.active);
  const monthlyTotal = activeSubs.reduce((s, x) => s + (x.monthlyCost ?? x.amount), 0);
  const annualTotal = activeSubs.reduce((s, x) => s + (x.annualCost ?? x.amount * 12), 0);

  const subTabsHtml = `
    <div class="lr-period-bar">
      <button class="lr-chip ${state.subsSubTab === "list" ? "active" : ""}" data-subs-tab="list">Échéancier</button>
      <button class="lr-chip ${state.subsSubTab === "sim" ? "active" : ""}" data-subs-tab="sim">Simulateur d'économies</button>
    </div>
  `;

  if (state.subsSubTab === "sim") {
    const pool = state.simInclHousing
      ? activeSubs
      : activeSubs.filter((x) => x.category !== "Logement/Énergie");
    const subKey = (x) => `${x.norm}|${x.amount}`;
    const chosen = pool.filter((x) => state.simChecked.has(subKey(x)));
    const savedAnnual = chosen.reduce((s, x) => s + (x.annualCost ?? x.amount * 12), 0);
    const poolAnnual = pool.reduce((s, x) => s + (x.annualCost ?? x.amount * 12), 0);
    const savedPct = poolAnnual > 0 ? Math.round((savedAnnual / poolAnnual) * 100) : 0;

    return `
      ${subTabsHtml}
      <section class="lr-section">
        <small>Cochez les abonnements à résilier ou renégocier pour mesurer l'impact immédiat.</small>
        <div class="lr-grid">
          <div class="lr-card">
            <h2>Économie / mois</h2>
            <div class="lr-card-val ${savedAnnual > 0 ? "ok" : ""}">${esc(fmtAmount(savedAnnual / 12, isPriv))}</div>
            <small>${chosen.length} coché${chosen.length > 1 ? "s" : ""}</small>
          </div>
          <div class="lr-card">
            <h2>Économie / an</h2>
            <div class="lr-card-val ${savedAnnual > 0 ? "ok" : ""}">${esc(fmtAmount(savedAnnual, isPriv))}</div>
            <small>${savedPct} % des abonnements</small>
          </div>
          <div class="lr-card">
            <h2>Gain sur 3 ans</h2>
            <div class="lr-card-val ${savedAnnual > 0 ? "ok" : ""}">${esc(fmtAmount(savedAnnual * 3, isPriv))}</div>
            <small>Projection 36 mois</small>
          </div>
        </div>
      </section>

      <section class="lr-section">
        <div class="opt">
          <span>Inclure « Logement/Énergie »</span>
          <input type="checkbox" id="sim-incl-housing" ${state.simInclHousing ? "checked" : ""} style="width:18px;height:18px;" />
        </div>

        <div class="lr-list">
          ${
            pool.length === 0
              ? `<div class="banner"><small>Aucun abonnement actif dans cette sélection.</small></div>`
              : pool
                  .map((sub) => {
                    const k = subKey(sub);
                    const checked = state.simChecked.has(k);
                    return `
                      <div class="item" data-sim-toggle="${esc(k)}">
                        <div class="item-left">
                          <input type="checkbox" ${checked ? "checked" : ""} style="width:18px;height:18px;pointer-events:none;flex-shrink:0;" />
                          <div style="min-width:0;">
                            <div class="item-title">${esc(sub.label)}</div>
                            <small class="tnum">${esc(sub.cadence || "Mensuelle")} · ${esc(sub.category)}</small>
                          </div>
                        </div>
                        <div class="item-right">
                          <div class="item-amount ${checked ? "ok" : ""}">${esc(fmtAmount(sub.annualCost ?? sub.amount * 12, isPriv))}/an</div>
                          <small class="tnum">${esc(fmtAmount(sub.amount, isPriv))}</small>
                        </div>
                      </div>
                    `;
                  })
                  .join("")
          }
        </div>
      </section>
    `;
  }

  const increases = state.dataset.priceIncreases || [];
  const increasesBanner = increases.length
    ? `<div class="banner bad-ring" style="flex-direction:column;align-items:stretch;gap:6px;">
        <h2 style="color:var(--bad);">Hausses de tarif détectées</h2>
        ${increases
          .map(
            (inc) => `
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(inc.label)}</span>
            <small class="tnum bad" style="flex-shrink:0;font-weight:600;">+${inc.pct.toFixed(1)} % (${esc(fmtAmount(inc.oldAmount, isPriv))} → ${esc(fmtAmount(inc.newAmount, isPriv))})</small>
          </div>
        `
          )
          .join("")}
      </div>`
    : "";

  return `
    ${subTabsHtml}
    ${increasesBanner}
    <section class="lr-section">
      <div class="lr-grid">
        <div class="lr-card">
          <h2>Coût mensuel</h2>
          <div class="lr-card-val">${esc(fmtAmount(monthlyTotal, isPriv))}</div>
          <small>${activeSubs.length} actif${activeSubs.length > 1 ? "s" : ""}</small>
        </div>
        <div class="lr-card">
          <h2>Coût annuel</h2>
          <div class="lr-card-val">${esc(fmtAmount(annualTotal, isPriv))}</div>
          <small>Projection 12 mois</small>
        </div>
      </div>
    </section>

    <section class="lr-section">
      <h2>Abonnements &amp; Prélèvements détectés</h2>
      <div class="lr-list">
        ${
          subs.length === 0
            ? `<div class="banner"><small>Aucun abonnement ou prélèvement détecté pour le moment.</small></div>`
            : subs
                .map(
                  (sub) => `
              <div class="item" data-sub-norm="${esc(sub.norm)}" style="${sub.active ? "" : "opacity:0.55;"}">
                <div class="item-left">
                  <span class="item-icon">${ICONS.repeat}</span>
                  <div style="min-width:0;">
                    <div class="item-title">${esc(sub.label)}</div>
                    <small class="tnum">${esc(sub.cadence || "Mensuelle")} · ${esc(sub.category)} · ${
                    sub.active
                      ? `Prochain : ${esc(sub.nextDate.split("-").reverse().join("/"))}`
                      : "Terminé"
                  }</small>
                  </div>
                </div>
                <div class="item-right">
                  <div class="item-amount">${esc(fmtAmount(-sub.amount, isPriv))}</div>
                  <small>${sub.count}×${sub.manual ? " · Manuel" : ""}</small>
                </div>
              </div>
            `
                )
                .join("")
        }
      </div>
    </section>
  `;
}

function renderSettings() {
  const theme = state.prefs.theme || "auto";
  const allCats = Array.from(
    new Set([
      ...Object.keys(DEFAULT_EXPENSE_RULES),
      ...Object.keys(state.prefs.rules || {}),
    ])
  );
  const budgets = state.prefs.budgets || {};
  const customRules = state.prefs.rules || {};
  const ruleCat = state.ruleEditCat || allCats[0];
  const customKws = customRules[ruleCat] || [];

  return `
    <section class="lr-section">
      <h2>Importer des CSV</h2>
      <div class="lr-dropzone" id="settings-dropzone" role="button" tabindex="0">
        ${ICONS.upload}
        <div style="font-weight:600;">Ajouter des relevés bancaires (.csv)</div>
        <small>Détection automatique UTF-8 / Windows-1252, séparateur et colonnes</small>
        <input type="file" accept="*/*" multiple id="settings-file-input" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;" />
      </div>

      ${
        state.sources.length
          ? `<div class="lr-list">
              ${state.sources
                .map(
                  (s) => `
                <div class="opt">
                  <div style="min-width:0;">
                    <div class="item-title">${esc(s.name)}</div>
                    <small class="tnum">${s.rows.length} opérations</small>
                  </div>
                  <button class="btn btn-ghost btn-icon" data-del-source="${esc(s.id)}" title="Supprimer">${ICONS.trash}</button>
                </div>
              `
                )
                .join("")}
            </div>`
          : ""
      }
    </section>

    <section class="lr-section">
      <h2>Apparence LaRuche</h2>
      <div class="opt">
        <span>Thème de l'interface</span>
        <select id="select-theme" style="width:auto;">
          <option value="auto" ${theme === "auto" ? "selected" : ""}>Auto (Système)</option>
          <option value="dark" ${theme === "dark" ? "selected" : ""}>Sombre</option>
          <option value="light" ${theme === "light" ? "selected" : ""}>Clair</option>
        </select>
      </div>
    </section>

    <section class="lr-section">
      <h2>Budgets mensuels (€)</h2>
      <div class="lr-list">
        ${allCats
          .map(
            (cat) => `
          <div class="opt">
            <span>${esc(cat)}</span>
            <input type="number" min="0" step="10" placeholder="0" data-budget-cat="${esc(cat)}" value="${
              budgets[cat] || ""
            }" style="width:110px;text-align:right;" />
          </div>
        `
          )
          .join("")}
      </div>
    </section>

    <section class="lr-section">
      <h2>Règles par mots-clés</h2>
      <details class="lr-card" style="padding:14px 16px;" ${state._rulesOpen ? "open" : ""}>
        <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
          <span>Mots-clés personnalisés</span>
          <small>${Object.values(customRules).reduce((s, a) => s + a.length, 0)} règle(s)</small>
        </summary>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
          <select id="rule-cat-select">
            ${allCats.map((c) => `<option value="${esc(c)}" ${c === ruleCat ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <div style="display:flex;gap:8px;">
            <input type="text" id="rule-kw-input" placeholder="Ajouter un mot-clé (ex. picard)" />
            <button class="btn btn-primary" id="rule-kw-add" type="button" style="flex-shrink:0;">Ajouter</button>
          </div>
          ${
            customKws.length
              ? `<div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${customKws
                    .map(
                      (kw) =>
                        `<button class="lr-chip" data-del-kw="${esc(kw)}" title="Supprimer">${esc(kw)} ×</button>`
                    )
                    .join("")}
                </div>`
              : `<small>Aucun mot-clé personnalisé pour cette catégorie (les règles par défaut restent actives).</small>`
          }
        </div>
      </details>
    </section>

    <section class="lr-section">
      <h2>Sauvegarde locale</h2>
      <div class="lr-grid">
        <button class="btn btn-secondary" id="btn-export-json">Exporter (.json)</button>
        <label class="btn btn-secondary" style="cursor:pointer;">
          Restaurer (.json)
          <input type="file" accept=".json" hidden id="input-import-json" />
        </label>
      </div>
      ${
        state.sources.length
          ? `<button class="btn btn-danger" id="btn-clear-all">Effacer toutes les données</button>`
          : ""
      }
      ${
        isStandalonePWA()
          ? `<small style="text-align:center;display:block;color:var(--ok);">Application installée (mode autonome)</small>`
          : window.__deferredInstallPrompt
          ? `<button class="btn btn-primary" id="btn-install-app">Installer l'application (PWA)</button>`
          : `<small style="text-align:center;display:block;">Pour installer : Chrome Android → menu ⋮ → « Ajouter à l'écran d'accueil » → « Installer » (iOS : Partager → Sur l'écran d'accueil)</small>`
      }
      <button class="btn btn-secondary" id="btn-update-sw">Mettre à jour l'application (vider le cache)</button>
      <small style="text-align:center;display:block;margin-top:4px;">Mbongo PWA · v27</small>
    </section>
  `;
}

function openCatFilterModal() {
  const allCats = Array.from(new Set(state.dataset.txs.map((t) => t.category))).sort((a, b) =>
    a.localeCompare(b, "fr")
  );
  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h2>Filtrer par catégorie</h2>
      <button class="btn btn-ghost" id="cat-filter-close" style="padding:4px 8px;">Fermer</button>
    </div>
    <div class="lr-cat-list" style="max-height:55vh;">
      <button type="button" class="lr-cat-opt ${state.categoryFilter === "ALL" ? "active" : ""}" data-pick-filter="ALL">
        <span>Toutes les catégories</span>
        ${state.categoryFilter === "ALL" ? ICONS.check : ""}
      </button>
      ${allCats
        .map(
          (c) => `
        <button type="button" class="lr-cat-opt ${state.categoryFilter === c ? "active" : ""}" data-pick-filter="${esc(c)}">
          <span>${esc(c)}</span>
          ${state.categoryFilter === c ? ICONS.check : ""}
        </button>
      `
        )
        .join("")}
    </div>
  `;
  openModal();
  document.getElementById("cat-filter-close").onclick = closeModal;
  modal.querySelectorAll("[data-pick-filter]").forEach((el) => {
    el.onclick = () => {
      state.categoryFilter = el.dataset.pickFilter;
      closeModal();
      render();
    };
  });
}

function openTxModal(tx) {
  const isPriv = !!state.prefs.private;
  const customCats = tx.flow === "exp"
    ? Object.keys(state.prefs.rules || {})
    : Object.keys(state.prefs.incomeRules || {});
  const baseCats = tx.flow === "exp"
    ? [...Object.keys(DEFAULT_EXPENSE_RULES), ...customCats, "Autre"]
    : [...Object.keys(DEFAULT_INCOME_RULES), ...customCats, "Autres revenus"];
  const cats = Array.from(new Set([...baseCats, tx.category].filter(Boolean)));

  const txType = tx.flow === "inc" ? "Revenu" : tx.recurring ? "Récurrent" : "Ponctuel";
  const isFixed = tx.recurring || tx.category === "Logement/Énergie" || tx.category === "Frais bancaires";
  const txNature =
    tx.flow === "inc"
      ? "Entrée"
      : tx.category === "Épargne/Virements internes"
      ? "Épargne / Interne"
      : isFixed
      ? "Charge fixe"
      : "Dépense variable";

  const sub = tx.flow === "exp"
    ? state.dataset.subscriptions.find((s) => s.norm === tx.norm && s.active) ||
      state.dataset.subscriptions.find((s) => s.norm === tx.norm)
    : null;

  const similar = state.dataset.txs.filter((t) => t.norm === tx.norm && t.id !== tx.id);
  const similarTotal = similar.reduce((s, t) => s + Math.abs(t.amount), Math.abs(tx.amount));
  const tagsStr = (tx.tags || []).join(", ");
  let currentCat = tx.category;

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
      <div style="display:flex;align-items:flex-start;gap:10px;min-width:0;">
        <span class="item-icon ${tx.flow === "inc" ? "in" : ""}" style="margin-top:2px;">${tx.flow === "inc" ? ICONS.in : ICONS.out}</span>
        <div style="min-width:0;">
          <h2>Détail de l'opération</h2>
          <div style="font-weight:700;font-size:1.08rem;margin-top:3px;word-break:break-word;">${esc(tx.label)}</div>
          <small>${esc(tx.catReason || "Classement automatique")}</small>
        </div>
      </div>
      <div class="tnum ${tx.flow === "inc" ? "ok" : "bad"}" style="font-size:1.25rem;font-weight:700;flex-shrink:0;">
        ${esc(fmtAmount(tx.amount, isPriv, tx.flow === "inc"))}
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:6px;">
      <span class="lr-badge ${tx.flow === "inc" || tx.recurring ? "ok" : ""}">${esc(txType)}</span>
      <span class="lr-badge">${esc(txNature)}</span>
      ${tx.refundCat ? `<span class="lr-badge ok">Remb. ${esc(tx.refundCat)}</span>` : ""}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div class="lr-card" style="padding:10px 12px;border-radius:14px;">
        <h2>Date</h2>
        <div class="tnum" style="font-weight:600;margin-top:2px;">${esc(tx.date.split("-").reverse().join("/"))}</div>
        <small>${esc(tx.sourceName)}</small>
      </div>
      <div class="lr-card" style="padding:10px 12px;border-radius:14px;">
        <h2>Occurrences</h2>
        <div class="tnum" style="font-weight:600;margin-top:2px;">${similar.length + 1}×</div>
        <small class="tnum">Total ${esc(fmtAmount(similarTotal, isPriv))}</small>
      </div>
    </div>

    ${
      sub
        ? `<div class="banner" style="padding:10px 14px;border-color:rgba(34,197,94,0.30);">
            <div>
              <div style="font-weight:600;">Abonnement ${esc(sub.cadence.toLowerCase())}</div>
              <small class="tnum">${sub.count}× · Coût annuel ${esc(fmtAmount(sub.annualCost, isPriv))}</small>
            </div>
            <small class="tnum ${sub.active ? "ok" : ""}" style="font-weight:600;">${sub.active ? `Prochain : ${esc(sub.nextDate.split("-").reverse().join("/"))}` : "Terminé"}</small>
          </div>`
        : ""
    }

    <div>
      <h2 style="margin-bottom:6px;">Catégorie</h2>
      <button type="button" class="lr-select-btn" id="modal-cat-btn">
        <span id="modal-cat-label">${esc(currentCat)}</span>
        ${ICONS.chevron}
      </button>
      <div id="modal-cat-picker" style="display:none;margin-top:8px;">
        <div class="lr-cat-list" id="modal-cat-list">
          ${cats
            .map(
              (c) => `
            <button type="button" class="lr-cat-opt ${c === currentCat ? "active" : ""}" data-pick-cat="${esc(c)}">
              <span>${esc(c)}</span>
              ${c === currentCat ? ICONS.check : ""}
            </button>
          `
            )
            .join("")}
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <input type="text" id="modal-new-cat" placeholder="Nouvelle catégorie…" />
          <button class="btn btn-primary" id="modal-new-cat-btn" type="button" style="flex-shrink:0;">Créer</button>
        </div>
      </div>
      ${tx.bankCat ? `<small style="display:block;margin-top:4px;">Catégorie banque : ${esc(tx.bankCat)}</small>` : ""}
    </div>

    <div>
      <h2 style="margin-bottom:6px;">Tags</h2>
      <input type="text" id="modal-tags-input" placeholder="ex. vacances, pro (séparés par virgule)" value="${esc(tagsStr)}" />
    </div>

    ${
      tx.flow === "exp"
        ? `
      <div class="opt">
        <span>Marquer comme abonnement récurrent</span>
        <input type="checkbox" id="modal-rec-toggle" ${tx.recurring ? "checked" : ""} style="width:18px;height:18px;" />
      </div>`
        : `
      <div>
        <h2 style="margin-bottom:6px;">Remboursement</h2>
        <select id="modal-refund-select">
          <option value="">Non (revenu normal)</option>
          ${[...Object.keys(DEFAULT_EXPENSE_RULES), ...Object.keys(state.prefs.rules || {})]
            .filter((v, i, a) => a.indexOf(v) === i)
            .map(
              (c) => `<option value="${esc(c)}" ${c === tx.refundCat ? "selected" : ""}>Déduire de : ${esc(c)}</option>`
            )
            .join("")}
        </select>
      </div>`
    }

    ${
      similar.length
        ? `<div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <h2>Historique marchand</h2>
              <small class="tnum">${similar.length} autre${similar.length > 1 ? "s" : ""}</small>
            </div>
            <div class="lr-list" style="max-height:130px;overflow-y:auto;">
              ${similar
                .slice(0, 6)
                .map(
                  (s) => `
                <div class="opt" style="padding:8px 10px;">
                  <small class="tnum">${esc(s.date.split("-").reverse().join("/"))}</small>
                  <small class="tnum ${s.flow === "inc" ? "ok" : ""}" style="font-weight:600;${s.flow === "exp" ? "color:var(--text);" : ""}">${esc(fmtAmount(s.amount, isPriv, s.flow === "inc"))}</small>
                </div>
              `
                )
                .join("")}
            </div>
          </div>`
        : ""
    }

    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px;">
      <button class="btn btn-secondary" id="modal-close">Fermer</button>
    </div>
  `;

  openModal();

  const catBtn = document.getElementById("modal-cat-btn");
  const catLabel = document.getElementById("modal-cat-label");
  const catPicker = document.getElementById("modal-cat-picker");
  const catList = document.getElementById("modal-cat-list");
  const newCatInput = document.getElementById("modal-new-cat");
  const newCatBtn = document.getElementById("modal-new-cat-btn");
  const tagsInput = document.getElementById("modal-tags-input");
  const recEl = document.getElementById("modal-rec-toggle");
  const refundEl = document.getElementById("modal-refund-select");

  const applyCategory = (pickedCat) => {
    currentCat = pickedCat;
    catLabel.textContent = pickedCat;
    catPicker.style.display = "none";
    catList.querySelectorAll("[data-pick-cat]").forEach((el) => {
      const isAct = el.dataset.pickCat === pickedCat;
      el.classList.toggle("active", isAct);
      const oldSvg = el.querySelector("svg");
      if (oldSvg) oldSvg.remove();
      if (isAct) el.insertAdjacentHTML("beforeend", ICONS.check);
    });
    state.prefs.corrections = state.prefs.corrections || {};
    state.prefs.corrections[tx.norm] = pickedCat;
    savePrefs(state.prefs);
    rebuild();
    toast(`Catégorie : ${pickedCat}`);
  };

  catBtn.onclick = () => {
    catPicker.style.display = catPicker.style.display === "none" ? "block" : "none";
  };

  catList.querySelectorAll("[data-pick-cat]").forEach((el) => {
    el.onclick = () => applyCategory(el.dataset.pickCat);
  });

  const commitNewCat = () => {
    const typed = newCatInput.value.trim().replace(/\s+/g, " ");
    if (!typed) {
      toast("Saisissez un nom de catégorie");
      newCatInput.focus();
      return;
    }
    const existing = cats.find((c) => c.toLowerCase() === typed.toLowerCase());
    const finalCat = existing || typed;
    if (!existing) {
      const ruleKey = tx.flow === "exp" ? "rules" : "incomeRules";
      state.prefs[ruleKey] = state.prefs[ruleKey] || {};
      if (!state.prefs[ruleKey][finalCat]) state.prefs[ruleKey][finalCat] = [];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lr-cat-opt";
      btn.dataset.pickCat = finalCat;
      btn.innerHTML = `<span>${esc(finalCat)}</span>`;
      btn.onclick = () => applyCategory(finalCat);
      catList.appendChild(btn);
    }
    newCatInput.value = "";
    applyCategory(finalCat);
  };

  newCatBtn.onclick = commitNewCat;
  newCatInput.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitNewCat();
    }
  };

  tagsInput.onchange = () => {
    const parsedTags = tagsInput.value
      .split(",")
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean);
    state.prefs.tags = state.prefs.tags || {};
    if (parsedTags.length) state.prefs.tags[tx.norm] = parsedTags;
    else delete state.prefs.tags[tx.norm];
    savePrefs(state.prefs);
    rebuild();
    toast("Tags enregistrés");
  };

  if (recEl) {
    recEl.onchange = () => {
      state.prefs.recFlags = state.prefs.recFlags || {};
      state.prefs.recFlags[tx.norm] = recEl.checked;
      savePrefs(state.prefs);
      rebuild();
      toast(recEl.checked ? "Marqué récurrent" : "Marqué ponctuel");
    };
  }

  if (refundEl) {
    refundEl.onchange = () => {
      state.prefs.refunds = state.prefs.refunds || {};
      if (refundEl.value) state.prefs.refunds[tx.norm] = refundEl.value;
      else delete state.prefs.refunds[tx.norm];
      savePrefs(state.prefs);
      rebuild();
      toast(refundEl.value ? `Remboursement → ${refundEl.value}` : "Revenu normal");
    };
  }

  document.getElementById("modal-close").onclick = closeModal;
}

function bindViewEvents() {
  document.querySelectorAll("[data-month]").forEach((el) => {
    el.onclick = () => {
      state.selectedMonth = el.dataset.month;
      state._userPickedAll = state.selectedMonth === "ALL";
      render();
    };
  });

  document.querySelectorAll("[data-goto]").forEach((el) => {
    el.onclick = () => {
      state.tab = el.dataset.goto;
      render();
    };
  });

  document.querySelectorAll("[data-cat-filter]").forEach((el) => {
    el.onclick = () => {
      state.categoryFilter = el.dataset.catFilter;
      state.searchQuery = "";
      state.flowFilter = "ALL";
      state.tab = "txs";
      render();
    };
  });

  const catBtn = document.getElementById("tx-cat-btn");
  if (catBtn) {
    catBtn.onclick = openCatFilterModal;
  }

  document.querySelectorAll("[data-flow]").forEach((el) => {
    el.onclick = () => {
      state.flowFilter = el.dataset.flow;
      render();
    };
  });

  const searchInput = document.getElementById("tx-search");
  if (searchInput) {
    searchInput.oninput = (e) => {
      state.searchQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const again = document.getElementById("tx-search");
      if (again) {
        again.focus();
        again.setSelectionRange(pos, pos);
      }
    };
  }

  document.querySelectorAll("[data-tx-id]").forEach((el) => {
    el.onclick = () => {
      const tx = state.dataset.txs.find((t) => t.id === el.dataset.txId);
      if (tx) openTxModal(tx);
    };
  });

  document.querySelectorAll("[data-subs-tab]").forEach((el) => {
    el.onclick = () => {
      state.subsSubTab = el.dataset.subsTab;
      render();
    };
  });

  const simHousing = document.getElementById("sim-incl-housing");
  if (simHousing) {
    simHousing.onchange = (e) => {
      state.simInclHousing = e.target.checked;
      render();
    };
  }

  document.querySelectorAll("[data-sim-toggle]").forEach((el) => {
    el.onclick = () => {
      const k = el.dataset.simToggle;
      if (state.simChecked.has(k)) state.simChecked.delete(k);
      else state.simChecked.add(k);
      render();
    };
  });

  document.querySelectorAll("[data-sub-norm]").forEach((el) => {
    el.onclick = () => {
      const tx = state.dataset.txs.find((t) => t.norm === el.dataset.subNorm && t.flow === "exp");
      if (tx) openTxModal(tx);
    };
  });

  const setupDrop = (zoneId, inputId) => {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    if (!zone || !input) return;
    zone.onclick = () => input.click();
    zone.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        input.click();
      }
    };
    input.onchange = (e) => {
      if (e.target.files?.length) {
        handleFiles(e.target.files);
        input.value = "";
      }
    };
    zone.ondragover = (e) => {
      e.preventDefault();
      zone.classList.add("dragover");
    };
    zone.ondragleave = () => zone.classList.remove("dragover");
    zone.ondrop = (e) => {
      e.preventDefault();
      zone.classList.remove("dragover");
      if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
    };
  };
  setupDrop("empty-dropzone", "empty-file-input");
  setupDrop("settings-dropzone", "settings-file-input");

  document.querySelectorAll("[data-del-source]").forEach((el) => {
    el.onclick = async () => {
      await deleteSource(el.dataset.delSource);
      state.sources = await getAllSources();
      rebuild();
      toast("Fichier supprimé");
    };
  });

  const selTheme = document.getElementById("select-theme");
  if (selTheme) {
    selTheme.onchange = (e) => {
      state.prefs.theme = e.target.value;
      savePrefs(state.prefs);
      applyThemeAttr();
    };
  }

  document.querySelectorAll("[data-budget-cat]").forEach((el) => {
    el.onchange = () => {
      state.prefs.budgets = state.prefs.budgets || {};
      const val = Number(el.value);
      if (val > 0) state.prefs.budgets[el.dataset.budgetCat] = val;
      else delete state.prefs.budgets[el.dataset.budgetCat];
      savePrefs(state.prefs);
    };
  });

  const btnExportCsv = document.getElementById("btn-export-tx-csv");
  if (btnExportCsv) {
    btnExportCsv.onclick = () => {
      let pool = state.selectedMonth === "ALL"
        ? state.dataset.txs
        : state.dataset.txs.filter((t) => t.month === state.selectedMonth);
      if (state.flowFilter === "exp") pool = pool.filter((t) => t.flow === "exp");
      else if (state.flowFilter === "inc") pool = pool.filter((t) => t.flow === "inc");
      else if (state.flowFilter === "other") pool = pool.filter((t) => t.category === "Autre");
      if (state.categoryFilter !== "ALL") pool = pool.filter((t) => t.category === state.categoryFilter);
      const q = state.searchQuery.trim().toLowerCase();
      if (q) {
        const qTag = q.startsWith("#") ? q.slice(1) : q;
        pool = pool.filter(
          (t) =>
            t.label.toLowerCase().includes(q) ||
            t.category.toLowerCase().includes(q) ||
            t.date.includes(q) ||
            t.amount.toFixed(2).includes(q) ||
            (t.tags && t.tags.some((tg) => tg.toLowerCase().includes(qTag)))
        );
      }
      const header = "Date;Libellé;Catégorie;Montant;Tags;Source";
      const lines = pool.map(
        (t) =>
          `${t.date};"${t.label.replace(/"/g, '""')}";"${t.category}";${t.amount.toFixed(2).replace(".", ",")};"${(t.tags || []).join(", ")}";"${t.sourceName}"`
      );
      const csv = "\uFEFF" + [header, ...lines].join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mbongo_operations_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast(`${pool.length} opérations exportées`);
    };
  }

  const ruleCatSel = document.getElementById("rule-cat-select");
  if (ruleCatSel) {
    ruleCatSel.onchange = (e) => {
      state.ruleEditCat = e.target.value;
      state._rulesOpen = true;
      render();
    };
  }
  const ruleKwInput = document.getElementById("rule-kw-input");
  const ruleKwAdd = document.getElementById("rule-kw-add");
  if (ruleKwAdd && ruleKwInput) {
    const addKw = () => {
      const kw = ruleKwInput.value.trim().toLowerCase();
      if (!kw) return;
      const cat = state.ruleEditCat || Object.keys(DEFAULT_EXPENSE_RULES)[0];
      state.prefs.rules = state.prefs.rules || {};
      state.prefs.rules[cat] = state.prefs.rules[cat] || [];
      if (!state.prefs.rules[cat].includes(kw)) {
        state.prefs.rules[cat].push(kw);
        savePrefs(state.prefs);
        state._rulesOpen = true;
        rebuild();
        toast(`Mot-clé « ${kw} » ajouté`);
      }
    };
    ruleKwAdd.onclick = addKw;
    ruleKwInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addKw();
      }
    };
  }
  document.querySelectorAll("[data-del-kw]").forEach((el) => {
    el.onclick = () => {
      const cat = state.ruleEditCat || Object.keys(DEFAULT_EXPENSE_RULES)[0];
      const list = (state.prefs.rules && state.prefs.rules[cat]) || [];
      state.prefs.rules[cat] = list.filter((k) => k !== el.dataset.delKw);
      savePrefs(state.prefs);
      state._rulesOpen = true;
      rebuild();
      toast("Mot-clé supprimé");
    };
  });

  const btnExport = document.getElementById("btn-export-json");
  if (btnExport) {
    btnExport.onclick = async () => {
      const json = await exportBackupJSON();
      const blob = new Blob([json], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mbongo_sauvegarde_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    };
  }

  const impJson = document.getElementById("input-import-json");
  if (impJson) {
    impJson.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const count = await importBackupJSON(await file.text());
        state.prefs = loadPrefs();
        state.sources = await getAllSources();
        applyThemeAttr();
        rebuild();
        toast(`Sauvegarde restaurée (${count} fichier${count > 1 ? "s" : ""})`);
      } catch (err) {
        toast(err.message || "Sauvegarde invalide");
      }
    };
  }

  const btnInstallApp = document.getElementById("btn-install-app");
  if (btnInstallApp) {
    btnInstallApp.onclick = () => triggerPWAInstall();
  }

  const btnUpdateSw = document.getElementById("btn-update-sw");
  if (btnUpdateSw) {
    btnUpdateSw.onclick = async () => {
      toast("Mise à jour du cache…");
      try {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
        await Promise.all([
          fetch("./index.html", { cache: "reload" }).catch(() => {}),
          fetch("./manifest.json?v=27", { cache: "reload" }).catch(() => {}),
          fetch("./sw.js", { cache: "reload" }).catch(() => {}),
        ]);
      } catch {
        // ignore and force reload
      }
      window.location.replace(`${window.location.pathname}?updated=${Date.now()}`);
    };
  }

  const btnClear = document.getElementById("btn-clear-all");
  if (btnClear) {
    btnClear.onclick = async () => {
      await clearAllSources();
      state.sources = [];
      rebuild();
      toast("Toutes les données ont été effacées");
    };
  }
}

function render() {
  const main = document.getElementById("main-content");
  if (state.tab === "overview") main.innerHTML = renderOverview();
  else if (state.tab === "txs") main.innerHTML = renderTransactions();
  else if (state.tab === "subs") main.innerHTML = renderSubscriptions();
  else main.innerHTML = renderSettings();

  document.querySelectorAll(".lr-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.tab);
  });

  bindViewEvents();
}

async function init() {
  if (window.location.search.includes("updated=")) {
    window.history.replaceState(null, "", window.location.pathname);
  }
  applyThemeAttr();

  const btnInstall = document.getElementById("btn-install");
  if (btnInstall) {
    btnInstall.innerHTML = ICONS.download;
    btnInstall.onclick = () => triggerPWAInstall();
  }
  window.addEventListener("mbongo-install-ready", updateInstallUI);
  window.addEventListener("mbongo-install-done", () => {
    toast("Mbongo installée");
    updateInstallUI();
  });

  document.getElementById("btn-private").onclick = () => {
    state.prefs.private = !state.prefs.private;
    savePrefs(state.prefs);
    updateHeader();
    render();
  };

  document.getElementById("btn-theme").onclick = () => {
    const order = ["auto", "dark", "light"];
    const cur = state.prefs.theme || "auto";
    state.prefs.theme = order[(order.indexOf(cur) + 1) % order.length];
    savePrefs(state.prefs);
    applyThemeAttr();
    toast(`Thème : ${state.prefs.theme === "auto" ? "Auto" : state.prefs.theme === "light" ? "Clair" : "Sombre"}`);
  };

  document.getElementById("btn-header-settings").onclick = () => {
    state.tab = "settings";
    render();
  };

  document.querySelectorAll(".lr-nav-btn").forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      render();
    };
  });

  document.getElementById("modal-backdrop").onclick = (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  };

  document.getElementById("nav-icon-home").innerHTML = ICONS.home;
  document.getElementById("nav-icon-txs").innerHTML = ICONS.list;
  document.getElementById("nav-icon-subs").innerHTML = ICONS.repeat;
  document.getElementById("nav-icon-settings").innerHTML = ICONS.settings;
  document.getElementById("btn-header-settings").innerHTML = ICONS.settings;

  state.sources = await getAllSources();
  rebuild();
  updateInstallUI();
}

init();
