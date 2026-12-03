'use strict';
// Thuisbatterij-simulatie zonder look-ahead (zuivere motor, geen HA, DOM, opslag of netwerk).
// Alles is een SIMULATIE op historische uurdata; er wordt niets aangestuurd.
//
// Verschil met eh20Simulate (battery-engine.cjs, ongewijzigd):
//  - Beslismoment t kent alleen prijzen die op dat moment bekend zijn (day-ahead: na 13:00 lokale tijd
//    ook morgen, anders alleen vandaag). Geen globaal percentiel over de hele dataset en geen venster
//    van 24 uur vooruit zoals de 'smart'-modus van eh20Simulate dat wel gebruikt.
//  - Beslissingen gebruiken ook nooit de import/export van een latere periode.
//  - Kostenbasis per opgeslagen kWh (net: inkoopprijs / laadrendement; zon: gemiste teruglevering) en
//    degradatiekosten per ontladen kWh bepalen of ontladen loont.
//  - Ontbrekende uren worden nooit als 0 ingevuld: geen beslissing, SOC blijft, dekking wordt gemeld.
// Prijzen in EUR/kWh, energie in kWh, vermogen in kW. Rijen: {t, end, import, export, price, [sell]} (ms).

const EH_BS_HOUR_MS = 3600000;
const EH_BS_DAYAHEAD_HOUR = 13; // lokale tijd waarop de prijzen van morgen bekend zijn

function ehBsNum(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// Eerste moment (ms) waarop prijzen NIET meer bekend zijn voor een beslissing op tijdstip t.
function ehBsKnownUntil(t) {
  const d = new Date(t);
  const days = d.getHours() >= EH_BS_DAYAHEAD_HOUR ? 2 : 1;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

function ehBsDayKey(t) {
  const d = new Date(t);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function ehBsMonthKey(t) { return ehBsDayKey(t).slice(0, 7); }

// Slijtagekosten (EUR per kWh doorvoer) uit aanschafprijs en verwachte cycli.
function ehBsWearPerKwh(capex, cycleLife, usableKwh) {
  const c = ehBsNum(capex), n = ehBsNum(cycleLife), u = ehBsNum(usableKwh);
  if (c === null || n === null || u === null || c < 0 || n <= 0 || u <= 0) return null;
  return c / (n * u);
}

function ehBsQuantile(sortedAsc, q) {
  if (!sortedAsc.length) return null;
  return sortedAsc[Math.floor(Math.max(0, Math.min(1, q)) * (sortedAsc.length - 1))];
}

function ehBsOptions(o) {
  o = o || {};
  const cap = ehBsNum(o.capacityKwh);
  const usablePct = ehBsNum(o.usablePct);
  const eta = ehBsNum(o.roundtrip);
  const cKw = ehBsNum(o.chargeKw), dKw = ehBsNum(o.dischargeKw);
  const gridLimit = ehBsNum(o.gridImportLimitKw);
  const wear = ehBsNum(o.wearEurPerKwh);
  const margin = ehBsNum(o.marginEur);
  const cheapQ = ehBsNum(o.cheapQuantile);
  const expensiveQ = ehBsNum(o.expensiveQuantile);
  const sell = ehBsNum(o.sell);
  const buy = ehBsNum(o.fallbackBuy);
  const strategy = o.strategy === 'solar' ? 'solar' : 'dayahead';
  const valid = cap !== null && cap > 0;
  const eff = eta !== null && eta > 0 && eta <= 1 ? eta : 0.88;
  const pct = usablePct !== null && usablePct > 0 && usablePct <= 100 ? usablePct : 100;
  return {
    valid, strategy, capacityKwh: cap, usableKwh: valid ? cap * pct / 100 : 0,
    chargeKw: cKw !== null && cKw > 0 ? cKw : 3, dischargeKw: dKw !== null && dKw > 0 ? dKw : 3,
    chargeEff: Math.sqrt(eff), dischargeEff: Math.sqrt(eff), roundtrip: eff,
    gridImportLimitKw: gridLimit !== null && gridLimit > 0 ? gridLimit : 9.2, // 1x40 A
    wear: wear !== null && wear >= 0 ? wear : 0, wearKnown: wear !== null && wear >= 0,
    margin: margin !== null && margin >= 0 ? margin : 0.015,
    cheapQ: cheapQ !== null ? cheapQ : 0.25, expensiveQ: expensiveQ !== null ? expensiveQ : 0.6,
    sell: sell !== null ? sell : null, fallbackBuy: buy !== null && buy >= 0 ? buy : null
  };
}

function ehBsSimulate(rowsIn, optsIn) {
  const o = ehBsOptions(optsIn);
  if (!o.valid || !Array.isArray(rowsIn)) return null;
  const rows = rowsIn.filter(r => r && Number.isFinite(r.t) && Number.isFinite(r.end) && r.end > r.t).slice().sort((a, b) => a.t - b.t);
  if (!rows.length) return null;
  const prices = rows.map(r => ehBsNum(r.price));
  // Rij met geldige P1-data (kWh import/export >= 0); anders een gat.
  const observed = rows.map(r => {
    const i = ehBsNum(r.import), e = ehBsNum(r.export);
    return i !== null && e !== null && i >= 0 && e >= 0;
  });
  let soc = 0, inventory = 0; // inventory = EUR kostenbasis van de opgeslagen kWh
  let pvCharged = 0, gridCharged = 0, delivered = 0;
  let avoided = 0, gridCost = 0, lostExport = 0, wearCost = 0;
  let unpricedHours = 0, gapHours = 0, valuationMissing = 0, peakSoc = 0;
  const points = [], daily = new Map();
  const day = k => { if (!daily.has(k)) daily.set(k, { day: k, month: k.slice(0, 7), avoided: 0, gridCost: 0, lostExport: 0, wear: 0, net: 0, delivered: 0, gridCharged: 0, pvCharged: 0, hours: 0, missingHours: 0 }); return daily.get(k); };

  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx], dk = day(ehBsDayKey(r.t));
    if (!observed[idx]) {
      gapHours++; dk.missingHours++;
      points.push({ t: r.t, soc, gap: true, chargedSolar: 0, chargedGrid: 0, discharged: 0 });
      continue;
    }
    dk.hours++;
    const imp = ehBsNum(r.import), exp = ehBsNum(r.export);
    const hours = Math.max(0, Math.min(1.1, (r.end - r.t) / EH_BS_HOUR_MS));
    const maxCharge = o.chargeKw * hours, maxDischarge = o.dischargeKw * hours;
    const buyPrice = prices[idx] !== null ? prices[idx] : o.fallbackBuy;
    const sell = ehBsNum(r.sell) !== null ? ehBsNum(r.sell) : o.sell;
    let chargedSolar = 0, chargedGrid = 0, used = 0;

    // 1) Overschot opslaan (geen prijskennis nodig; waardering van de gemiste teruglevering wel).
    if (exp > 0) {
      const space = Math.max(0, (o.usableKwh - soc) / o.chargeEff);
      chargedSolar = Math.max(0, Math.min(exp, maxCharge, space));
      if (chargedSolar > 0) {
        soc += chargedSolar * o.chargeEff;
        pvCharged += chargedSolar; dk.pvCharged += chargedSolar;
        if (sell !== null) {
          lostExport += chargedSolar * sell; dk.lostExport += chargedSolar * sell;
          inventory += chargedSolar * sell;
        } else valuationMissing++;
      }
    }

    // 2) Beslissen met alleen bekende prijzen: huidig uur t/m 'known until'.
    if (o.strategy === 'dayahead' && exp === 0) {
      if (prices[idx] === null) unpricedHours++;
      else {
        const until = ehBsKnownUntil(r.t);
        const known = [];
        let laterMax = -Infinity;
        for (let j = idx; j < rows.length && rows[j].t < until; j++) {
          if (prices[j] === null) continue;
          known.push(prices[j]);
          if (j > idx && prices[j] > laterMax) laterMax = prices[j];
        }
        const sorted = known.slice().sort((a, b) => a - b);
        const cheapLimit = ehBsQuantile(sorted, o.cheapQ), expLimit = ehBsQuantile(sorted, o.expensiveQ);
        const p = prices[idx];
        // Laden van het net: goedkoop uur en een later bekend uur dat het rendement + slijtage + marge dekt.
        if (p <= cheapLimit && laterMax * o.roundtrip - o.wear > p + o.margin) {
          const gridRoom = Math.max(0, o.gridImportLimitKw * hours - imp);
          chargedGrid = Math.max(0, Math.min(maxCharge, (o.usableKwh - soc) / o.chargeEff, gridRoom));
          if (chargedGrid > 0) {
            soc += chargedGrid * o.chargeEff;
            gridCharged += chargedGrid; dk.gridCharged += chargedGrid;
            gridCost += chargedGrid * p; dk.gridCost += chargedGrid * p;
            inventory += chargedGrid * p;
          }
        }
        // Ontladen: alleen als de prijs boven de kostenbasis + slijtage + marge ligt en in de dure kant van het bekende venster.
        if (chargedGrid === 0 && imp > 0 && soc > 1e-9 && p >= expLimit) {
          const basisPerStored = inventory / soc;
          const gainPerStored = p * o.dischargeEff - o.wear * o.dischargeEff - basisPerStored;
          if (gainPerStored > o.margin * o.dischargeEff) {
            used = Math.max(0, Math.min(imp, maxDischarge, soc * o.dischargeEff));
          }
        }
      }
    } else if (o.strategy === 'solar' && exp === 0 && imp > 0 && soc > 1e-9) {
      // Alleen zonne-overschot opgeslagen; terugvoeren naar de woning zodra er import is.
      if (buyPrice === null) valuationMissing++;
      used = Math.max(0, Math.min(imp, maxDischarge, soc * o.dischargeEff));
    }

    if (used > 0) {
      const storedOut = used / o.dischargeEff;
      const basis = soc > 0 ? inventory / soc : 0;
      soc -= storedOut; inventory = Math.max(0, inventory - basis * storedOut);
      if (soc < 1e-9) { soc = 0; inventory = 0; }
      delivered += used; dk.delivered += used;
      const value = buyPrice !== null ? used * buyPrice : 0;
      avoided += value; dk.avoided += value;
      const w = used * o.wear; wearCost += w; dk.wear += w;
    }
    soc = Math.max(0, Math.min(o.usableKwh, soc));
    peakSoc = Math.max(peakSoc, soc);
    points.push({ t: r.t, soc, chargedSolar, chargedGrid, discharged: used, price: prices[idx] });
  }

  const dailyList = [...daily.values()].sort((a, b) => a.day < b.day ? -1 : 1);
  for (const d of dailyList) d.net = d.avoided - d.gridCost - d.lostExport - d.wear;
  const net = avoided - gridCost - lostExport - wearCost;
  const priceComplete = prices.every(p => p !== null);
  return {
    strategy: o.strategy, capacityKwh: o.capacityKwh, usableKwh: o.usableKwh, roundtrip: o.roundtrip,
    chargeKw: o.chargeKw, dischargeKw: o.dischargeKw, wearEurPerKwh: o.wear, wearKnown: o.wearKnown,
    points, daily: dailyList,
    totals: { pvCharged, gridCharged, delivered, avoided, gridCost, lostExport, wearCost, net,
      cycles: o.usableKwh > 0 ? delivered / o.usableKwh : null },
    endingSoc: soc, endingInventoryEur: inventory, peakSoc,
    coverage: { rows: rows.length, observedHours: rows.length - gapHours, missingHours: gapHours, unpricedHours,
      priceComplete, valuationMissing, ratio: rows.length ? (rows.length - gapHours) / rows.length : 0 },
    assumptions: { sellKnown: o.sell !== null, fallbackBuyUsed: rows.some((r, i) => prices[i] === null && observed[i]) && o.fallbackBuy !== null }
  };
}

// Samenvatting per dag/maand/jaar, terugverdientijd en eerlijke annualisering.
// Annualisering alleen bij >= 28 geobserveerde dagen en >= 90% dekking; anders null (geen schijnnauwkeurigheid).
function ehBsSummarize(sim, capex) {
  if (!sim) return { available: false };
  const days = sim.daily.filter(d => d.hours > 0);
  const months = new Map();
  for (const d of days) {
    const m = months.get(d.month) || { month: d.month, days: 0, net: 0, delivered: 0, avoided: 0, gridCost: 0, lostExport: 0, wear: 0 };
    m.days++; m.net += d.net; m.delivered += d.delivered; m.avoided += d.avoided; m.gridCost += d.gridCost; m.lostExport += d.lostExport; m.wear += d.wear;
    months.set(d.month, m);
  }
  const n = days.length;
  const perDay = n ? sim.totals.net / n : null;
  const enough = n >= 28 && sim.coverage.ratio >= 0.9 && sim.coverage.valuationMissing === 0;
  const annual = enough ? perDay * 365 : null;
  const cx = ehBsNum(capex);
  const payback = cx !== null && cx > 0 && annual !== null && annual > 0 ? cx / annual : null;
  return {
    available: true, observedDays: n, perDay, perMonth: enough ? perDay * 365 / 12 : null, perYear: annual,
    months: [...months.values()].sort((a, b) => a.month < b.month ? -1 : 1),
    paybackYears: payback,
    reason: enough ? null : (n < 28 ? 'minder dan 28 geobserveerde dagen' : sim.coverage.ratio < 0.9 ? 'dekking onder 90%' : 'waardering ontbreekt voor enkele uren'),
    seasonalCaveat: n < 330 ? 'Periode korter dan een jaar: een jaarcijfer is een extrapolatie met seizoensrisico.' : null
  };
}

// Vergelijk capaciteiten met dezelfde rijen en opties. capexByKwh: functie of getal (EUR per kWh) voor aanschaf.
function ehBsCompare(rows, capacities, optsIn, capexFor) {
  const base = optsIn || {};
  return (Array.isArray(capacities) ? capacities : []).map(cap => {
    const usable = cap * (ehBsNum(base.usablePct) || 100) / 100;
    const capex = typeof capexFor === 'function' ? capexFor(cap) : (ehBsNum(capexFor) !== null ? ehBsNum(capexFor) * cap : null);
    const wear = ehBsNum(base.wearEurPerKwh) !== null ? base.wearEurPerKwh : (capex !== null && ehBsNum(base.cycleLife) !== null ? ehBsWearPerKwh(capex, base.cycleLife, usable) : null);
    const sim = ehBsSimulate(rows, Object.assign({}, base, { capacityKwh: cap, wearEurPerKwh: wear }));
    return { capacityKwh: cap, capex, wearEurPerKwh: wear, sim, summary: ehBsSummarize(sim, capex) };
  });
}

if (typeof module !== 'undefined' && module) {
  try {
    if (module.exports) Object.assign(module.exports, { ehBsNum, ehBsKnownUntil, ehBsWearPerKwh, ehBsSimulate, ehBsSummarize, ehBsCompare });
  } catch (_) {}
}
