// content.js - Market selector + strict scoping per MarketWrapper_
// Output: player+line rows, Over/Under paired by line, implied prob SUM, sorted LOWEST first
(function () {
  const TAG = "[OC]";
  const STORAGE_KEY = "oc_selected_market_id";
  console.log(`${TAG} content script starting`);

  // --- UI ---
  const toggleBtn = document.createElement("button");
  toggleBtn.className = "oc-toggle-btn";
  toggleBtn.textContent = "Odds View";
  toggleBtn.title = "Show/hide personal view panel";
  document.documentElement.appendChild(toggleBtn);

  const panel = document.createElement("div");
  panel.className = "oc-personal-panel";
  panel.style.display = "none";
  panel.innerHTML = `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:8px;">
      <div style="flex:1;min-width:0;">
        <div style="font-size:12px;color:#022E4A;font-weight:700;margin-bottom:4px;">Market</div>
        <select id="oc-market-select" style="width:100%;padding:6px;border-radius:6px;">
          <option value="">(loading markets…)</option>
        </select>
        <div id="oc-market-hint" style="font-size:11px;opacity:0.7;margin-top:4px;"></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;flex:0 0 auto;">
        <button id="oc-refresh" style="padding:6px;border-radius:6px;cursor:pointer">Refresh</button>
        <button id="oc-close" style="padding:6px;border-radius:6px;cursor:pointer">Close</button>
      </div>
    </div>
    <div id="oc-content">Waiting…</div>
  `;
  document.documentElement.appendChild(panel);

  toggleBtn.addEventListener("click", () => {
    const showing = panel.style.display !== "none";
    panel.style.display = showing ? "none" : "block";
    toggleBtn.textContent = showing ? "Odds View" : "Hide Odds";
  });

  const refreshBtn = panel.querySelector("#oc-refresh");
  const closeBtn = panel.querySelector("#oc-close");
  const contentDiv = panel.querySelector("#oc-content");
  const marketSelect = panel.querySelector("#oc-market-select");
  const marketHint = panel.querySelector("#oc-market-hint");

  closeBtn.addEventListener("click", () => {
    panel.style.display = "none";
    toggleBtn.textContent = "Odds View";
  });

  refreshBtn.addEventListener("click", () => {
    console.log(`${TAG} manual refresh`);
    rebuildMarketList();
    scanAndRender();
  });

  marketSelect.addEventListener("change", () => {
    const id = marketSelect.value || "";
    try { localStorage.setItem(STORAGE_KEY, id); } catch {}
    scanAndRender();
  });

  function escapeHtml(s) {
    if (!s) return "";
    return s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.offsetParent === null) return false;
    const r = el.getBoundingClientRect?.();
    return r ? (r.width > 0 && r.height > 0) : true;
  }

  // --- Market discovery ---
  // Markets appear to use: <h2 id="market_header_XXXX" aria-controls="XXXX">Title</h2>
  function listMarketHeaders() {
    const hs = Array.from(document.querySelectorAll("h2[aria-controls]"));
    const items = [];
    for (const h of hs) {
      const title = (h.textContent || "").trim();
      const ctrl = h.getAttribute("aria-controls");
      if (!title || !ctrl) continue;
      // you can loosen this if needed; I keep visible-only to avoid hidden/duplicate headers
      if (!isVisible(h)) continue;
      items.push({ title, ctrl, headerEl: h });
    }
    // de-dupe by ctrl (some pages re-render)
    const seen = new Set();
    return items.filter(x => (seen.has(x.ctrl) ? false : (seen.add(x.ctrl), true)));
  }

  function rebuildMarketList() {
    const markets = listMarketHeaders();

    // Save currently selected ctrl if still present
    const current = marketSelect.value || "";
    let desired = current;

    if (!desired) {
      try { desired = localStorage.getItem(STORAGE_KEY) || ""; } catch {}
    }

    // Rebuild options
    marketSelect.innerHTML = "";
    if (!markets.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "(no markets detected yet)";
      marketSelect.appendChild(opt);
      marketHint.textContent = "Open Player Betting / expand markets, then Refresh.";
      return;
    }

    // Sort markets by title (you can change this to keep page order)
    markets.sort((a, b) => a.title.localeCompare(b.title));

    for (const m of markets) {
      const opt = document.createElement("option");
      opt.value = m.ctrl; // stable id for that market
      opt.textContent = m.title;
      marketSelect.appendChild(opt);
    }

    // Choose selection:
    // 1) previously selected if exists
    // 2) otherwise prefer "Player Shots On Target" if present
    // 3) otherwise first
    const hasDesired = desired && markets.some(m => m.ctrl === desired);
    if (hasDesired) {
      marketSelect.value = desired;
    } else {
      const preferred = markets.find(m => m.title.trim().toLowerCase() === "player shots on target");
      marketSelect.value = preferred ? preferred.ctrl : markets[0].ctrl;
      try { localStorage.setItem(STORAGE_KEY, marketSelect.value); } catch {}
    }

    marketHint.textContent = `Detected ${markets.length} market(s).`;
  }

  // --- Find the MarketWrapper for the selected market ---
  function findNearestMarketWrapper(el) {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const cls = cur.className;
      if (typeof cls === "string" && cls.includes("MarketWrapper_")) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function getSelectedMarketRoot() {
    const ctrl = marketSelect.value || "";
    if (!ctrl) return null;

    // Find header by aria-controls
    const header = document.querySelector(`h2[aria-controls="${CSS.escape(ctrl)}"]`);
    if (header) {
      const w = findNearestMarketWrapper(header);
      if (w) return { root: w, header };
    }

    // Fallback: find region by id="ctrl"
    const region = document.getElementById(ctrl);
    if (region) {
      const w2 = findNearestMarketWrapper(region);
      if (w2) return { root: w2, header: header || null };
      return { root: region, header: header || null };
    }

    return null;
  }

  // --- Odds parsing helpers: implied probability SUM ---
  function oddsToDecimal(oddStr) {
    if (!oddStr) return null;
    const s = oddStr.trim().toUpperCase();

    if (s === "EVS" || s === "EVENS") return 2.0;
    if (s === "N/A" || s === "—" || s === "-") return null;

    const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (frac) {
      const a = parseFloat(frac[1]);
      const b = parseFloat(frac[2]);
      if (b === 0) return null;
      return 1.0 + (a / b);
    }

    const dec = s.match(/^(\d+(?:\.\d+)?)$/);
    if (dec) {
      const v = parseFloat(dec[1]);
      return Number.isFinite(v) ? v : null;
    }

    return null;
  }

  // best price = highest decimal odds (lowest implied probability)
  function bestOdds(oddsList) {
    let best = null; // { display, dec, p }
    for (const o of (oddsList || [])) {
      const dec = oddsToDecimal(o);
      if (dec == null || dec <= 0) continue;
      const p = 1.0 / dec;
      if (!best || dec > best.dec) best = { display: o, dec, p };
    }
    return best;
  }

  // --- odds extraction scoped to current bet-name <p> only ---
  function extractOddsForBetNameP(pEl) {
    const odds = [];
    let sib = pEl.nextElementSibling;

    while (sib && !(sib.tagName === "P" && (sib.className || "").includes("MarketExpanderBetName"))) {
      if ((sib.tagName === "BUTTON" || sib.getAttribute("role") === "button") && (sib.textContent || "").trim()) {
        const isLocked = !!sib.closest('[class*="LockWrapper"]');
        if (!isLocked) odds.push((sib.textContent || "").trim());
      } else if (sib.querySelectorAll) {
        const btns = Array.from(sib.querySelectorAll("button,[role='button']"));
        for (const b of btns) {
          const t = (b.textContent || "").trim();
          if (!t) continue;
          const isLocked = !!b.closest('[class*="LockWrapper"]');
          if (!isLocked) odds.push(t);
        }
      }
      sib = sib.nextElementSibling;
    }

    const seen = new Set();
    return odds.filter(o => (seen.has(o) ? false : (seen.add(o), true)));
  }

  // --- Parse within selected market only ---
  function parsePlayerLineRows(marketRoot) {
    const map = new Map();

    const pEls = Array.from(marketRoot.querySelectorAll("p[class*='MarketExpanderBetName']"));
    for (const p of pEls) {
      const txt = (p.textContent || "").trim();
      if (!txt) continue;

      // This parser expects "Player Name Over 0.5" / "Player Name Under 1.5"
      // If a chosen market doesn't use this format, it will simply show no rows.
      const m = txt.match(/^(.*?)\s+(Over|Under)\s+(\d+(?:\.\d+)?)/i);
      if (!m) continue;

      const playerName = m[1].trim();
      const side = m[2].toLowerCase();
      const line = m[3];
      const lineNum = parseFloat(line);

      const key = `${playerName}||${line}`;
      if (!map.has(key)) {
        map.set(key, { playerName, line, lineNum, overOdds: [], underOdds: [] });
      }

      const oddsForThisLine = extractOddsForBetNameP(p);
      const rec = map.get(key);
      if (side === "over") rec.overOdds = oddsForThisLine;
      if (side === "under") rec.underOdds = oddsForThisLine;
    }

    const rows = Array.from(map.values()).map(r => {
      const bestOver = bestOdds(r.overOdds);
      const bestUnder = bestOdds(r.underOdds);
      const sum = (bestOver && bestUnder) ? (bestOver.p + bestUnder.p) : null;
      return { ...r, bestOver, bestUnder, sum };
    });

    // sort: sum ASC (lowest first), rows with both sides first
    rows.sort((a, b) => {
      const ap = a.sum;
      const bp = b.sum;
      const aHas = ap != null;
      const bHas = bp != null;

      if (aHas && bHas) return ap - bp;
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;

      const pn = a.playerName.localeCompare(b.playerName);
      if (pn !== 0) return pn;
      return b.lineNum - a.lineNum;
    });

    return rows;
  }

  function render(rows, marketInfo) {
    if (!marketInfo || !marketInfo.root) {
      contentDiv.innerHTML = `<div>Couldn’t locate the selected market yet. Open Player Betting / expand the market and click Refresh.</div>`;
      return;
    }

    const title = (marketInfo.header?.textContent || "Selected Market").trim();
    const rootCls = typeof marketInfo.root.className === "string" ? marketInfo.root.className : "(no class)";
    const debugLine = `<div style="font-size:11px;opacity:0.7;margin-bottom:6px;">
      Market: <b>${escapeHtml(title)}</b><br/>
      Scoped to: ${escapeHtml(rootCls)}
    </div>`;

    if (!rows.length) {
      contentDiv.innerHTML = debugLine + `<div>No Over/Under rows detected in this market (or it uses a different format).</div>`;
      return;
    }

    const table = document.createElement("table");
    table.className = "oc-personal-table";
    table.innerHTML = `
      <thead>
        <tr>
          <th>Player</th>
          <th>Line</th>
          <th>Over odds</th>
          <th>Under odds</th>
          <th>P(Over)+P(Under)</th>
        </tr>
      </thead>
    `;

    const tbody = document.createElement("tbody");
    for (const r of rows) {
      const overTxt = r.overOdds.length ? r.overOdds.join(" | ") : "";
      const underTxt = r.underOdds.length ? r.underOdds.join(" | ") : "";
      const sumTxt = (r.sum != null) ? ((r.sum * 100).toFixed(2) + "%") : "";

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(r.playerName)}</td>
        <td>${escapeHtml(r.line)}</td>
        <td>${escapeHtml(overTxt)}</td>
        <td>${escapeHtml(underTxt)}</td>
        <td>${escapeHtml(sumTxt)}</td>
      `;
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    contentDiv.innerHTML = debugLine;
    contentDiv.appendChild(table);

    panel.style.display = "block";
    toggleBtn.textContent = "Hide Odds";
  }

  function scanAndRender() {
    console.log(`${TAG} scanning...`);
    const info = getSelectedMarketRoot();
    if (!info) {
      console.log(`${TAG} selected market root not found`);
      render([], null);
      return;
    }
    const rows = parsePlayerLineRows(info.root);
    console.log(`${TAG} rows`, rows);
    render(rows, info);
  }

  // Mutation observer: rebuild list and rescan when markets are injected/expanded
  const obs = new MutationObserver(() => {
    clearTimeout(window.__ocScanT);
    window.__ocScanT = setTimeout(() => {
      // keep selection if possible
      rebuildMarketList();
      scanAndRender();
    }, 250);
  });
  obs.observe(document.body, { childList: true, subtree: true });

  // Initial build + scan
  setTimeout(() => {
    rebuildMarketList();
    scanAndRender();
  }, 800);
})();
