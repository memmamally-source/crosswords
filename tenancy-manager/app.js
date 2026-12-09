/* Tenancy Manager: a client-side prototype. All data lives in this browser (localStorage). */
(function () {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const MON = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MS = MON.map(m => m.slice(0, 3));
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
let TODAY = todayStr(), CUR = TODAY.slice(0, 7);
const ymOf = d => (d || '').slice(0, 7);
function addYM(ym, n) { let y = +ym.slice(0, 4), m = +ym.slice(5) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + pad(m + 1); }
const diffYM = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));
const ymL = ym => MS[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4);
const ymLL = ym => MON[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4);
const dL = d => d ? (+d.slice(8)) + ' ' + MS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4) : '—';
const daysIn = ym => new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
const endOf = ym => ym + '-' + pad(daysIn(ym));
function addDays(d, n) { const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8) + n); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); }
const dnum = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8));
const daysBetween = (a, b) => Math.round((dnum(b) - dnum(a)) / 864e5);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const sum = (a, f = x => x) => r2(a.reduce((s, x) => s + (+f(x) || 0), 0));
const uid = p => p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);
function money(n, dp = 2) {
  n = r2(n); const neg = n < 0; const [i, f] = Math.abs(n).toFixed(dp).split('.');
  return (neg ? '−' : '') + (D.settings.cur || 'R') + '\u00a0' + i.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + (dp ? '.' + f : '');
}
const m0 = n => money(n, 0);
const mz = n => Math.abs(n) < 0.005 ? '<span class="mute">—</span>' : money(n);
const pill = (t, c) => `<span class="pill ${c}">${esc(t)}</span>`;
const months = (from, to) => { const a = []; for (let m = from; m <= to; m = addYM(m, 1)) a.push(m); return a; };

/* ---------- data ---------- */
const KEY = 'tenancy-manager.v1';
let D = null;
const EC = new Map();
function save() { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { /* storage unavailable */ } }
function load() { try { const s = localStorage.getItem(KEY); if (s) { const d = JSON.parse(s); if (d && d.v === 1) return d; } } catch (e) {} return null; }
function blank() {
  return { v: 1, settings: { company: 'My Property Portfolio', cur: 'R', muniTiming: 'following', depRate: 5.25, ledgerStart: CUR, refundDays: 14, prorate: true },
    properties: [], units: [], tenants: [], leases: [], bills: [], payments: [], adjustments: [], depEvents: [], tickets: [] };
}
const byId = (a, id) => a.find(x => x.id === id);
const unit = id => byId(D.units, id), prop = id => byId(D.properties, id), ten = id => byId(D.tenants, id), lease = id => byId(D.leases, id);
const unitsOf = pid => D.units.filter(u => u.propertyId === pid);
function unitName(u, short) {
  if (!u) return '—'; const p = prop(u.propertyId); const multi = unitsOf(u.propertyId).length > 1;
  return (p ? p.name : '') + (multi ? (short ? ' · ' : ', ') + u.label : '');
}
const tName = l => (ten(l.tenantId) || {}).name || '—';
const isLive = l => !l.moveOut || l.moveOut >= TODAY;
const leaseOfUnit = id => D.leases.find(l => l.unitId === id && isLive(l));
const liveLeases = () => D.leases.filter(isLive);

/* ---------- ledger engine ---------- */
const recov = b => r2((+b.water || 0) + (+b.elec || 0) + (+b.refuse || 0) + (+b.sewer || 0) + (+b.other || 0));
const billTotal = b => r2(recov(b) + (+b.rates || 0));
const chargeMonthOf = bym => D.settings.muniTiming === 'same' ? bym : addYM(bym, 1);

function rentFor(l, ym) {
  const sYM = ymOf(l.start); if (ym < sYM) return 0;
  const yrs = Math.floor(diffYM(sYM, ym) / 12);
  let r = r2((+l.rent || 0) * Math.pow(1 + (+l.esc || 0) / 100, yrs));
  if (D.settings.prorate && ym === sYM && +l.start.slice(8) > 1) { const dim = daysIn(ym); r = r2(r * (dim - +l.start.slice(8) + 1) / dim); }
  return r;
}
function nextEscalation(l) {
  if (!(+l.esc > 0)) return null; const sYM = ymOf(l.start);
  let k = Math.floor(diffYM(sYM, CUR) / 12) + 1; const ym = addYM(sYM, k * 12);
  return { ym, date: ym + '-01', rent: r2((+l.rent) * Math.pow(1 + l.esc / 100, k)) };
}
function muniFor(l, ym) {
  const u = unit(l.unitId); if (!u) return null;
  const bym = D.settings.muniTiming === 'same' ? ym : addYM(ym, -1);
  if (bym < ymOf(l.start)) return null;
  const b = D.bills.find(x => x.propertyId === u.propertyId && x.month === bym); if (!b) return null;
  const share = u.share == null ? 100 : +u.share;
  const amt = r2(recov(b) * share / 100); if (!amt) return null;
  return { amt, bill: b, desc: 'Municipal ' + ymLL(bym) + ' less rates' + (share < 100 ? ' · ' + share + '% share' : '') };
}
function entries(l) {
  if (EC.has(l.id)) return EC.get(l.id);
  const s = D.settings, out = [], sYM = ymOf(l.start);
  const from = sYM < s.ledgerStart ? s.ledgerStart : sYM;
  const mo = l.moveOut ? ymOf(l.moveOut) : null;
  let to = CUR; if (mo) { const t = addYM(mo, s.muniTiming === 'same' ? 0 : 1); if (t < to) to = t; }
  if (+l.opening && sYM < s.ledgerStart) out.push({ date: s.ledgerStart + '-01', type: 'open', desc: 'Balance brought forward', amt: +l.opening });
  for (let ym = from; ym <= to; ym = addYM(ym, 1)) {
    if (!mo || ym <= mo) { const r = rentFor(l, ym); if (r) out.push({ date: ym + '-01', type: 'rent', desc: 'Rent ' + ymLL(ym) + ' in advance' + (ym === sYM && s.prorate && +l.start.slice(8) > 1 ? ' (pro rata from ' + dL(l.start) + ')' : ''), amt: r }); }
    const m = muniFor(l, ym); if (m) out.push({ date: ym + '-01', type: 'muni', desc: m.desc, amt: m.amt, billId: m.bill.id });
  }
  D.adjustments.forEach(a => { if (a.leaseId === l.id) out.push({ date: a.date, type: 'adj', desc: a.desc, amt: +a.amount, id: a.id }); });
  D.payments.forEach(p => { if (p.leaseId === l.id) out.push({ date: p.date, type: 'pay', desc: 'Payment · ' + p.method + (p.ref ? ' · ' + p.ref : ''), amt: -p.amount, id: p.id }); });
  D.depEvents.forEach(e => { if (e.leaseId === l.id && e.type === 'applied') out.push({ date: e.date, type: 'dep', desc: 'Deposit applied to account', amt: -e.amount, id: e.id }); });
  const ord = { open: 0, rent: 1, muni: 2, adj: 3, dep: 4, pay: 5 };
  out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : ord[a.type] - ord[b.type]);
  let bal = 0; out.forEach(e => { bal = r2(bal + e.amt); e.bal = bal; e.ym = ymOf(e.date); });
  EC.set(l.id, out); return out;
}
const balance = l => { const e = entries(l); return e.length ? e[e.length - 1].bal : 0; };
function monthRow(l, ym) {
  const r = { l, open: 0, rent: 0, muni: 0, adj: 0, pay: 0 };
  entries(l).forEach(e => {
    if (e.type === 'open') { if (e.ym <= ym) r.open += e.amt; return; }
    if (e.ym < ym) r.open += e.amt;
    else if (e.ym === ym) { if (e.type === 'rent') r.rent += e.amt; else if (e.type === 'muni') r.muni += e.amt; else if (e.type === 'adj') r.adj += e.amt; else r.pay -= e.amt; }
  });
  ['open', 'rent', 'muni', 'adj', 'pay'].forEach(k => r[k] = r2(r[k]));
  r.close = r2(r.open + r.rent + r.muni + r.adj - r.pay); return r;
}
function aging(l) {
  const es = entries(l); let credit = -sum(es.filter(e => e.amt < 0), e => e.amt);
  const b = { cur: 0, d30: 0, d60: 0, d90: 0 };
  es.forEach(e => {
    if (e.amt <= 0) return; let left = e.amt; const use = Math.min(left, credit); left -= use; credit -= use;
    if (left > 0.004) { const age = daysBetween(e.date, TODAY); b[age <= 30 ? 'cur' : age <= 60 ? 'd30' : age <= 90 ? 'd60' : 'd90'] += left; }
  });
  Object.keys(b).forEach(k => b[k] = r2(b[k])); b.total = r2(b.cur + b.d30 + b.d60 + b.d90); b.credit = r2(Math.max(credit, 0)); return b;
}
function depInfo(l) {
  const s = D.settings, ev = D.depEvents.filter(e => e.leaseId === l.id).sort((a, b) => a.date < b.date ? -1 : 1);
  const dep = +l.deposit || 0; const tot = t => sum(ev.filter(e => e.type === t), e => e.amount);
  const refundEv = ev.filter(e => e.type === 'refund').pop();
  const stop = refundEv ? refundEv.date : TODAY;
  const mths = Math.max(0, diffYM(ymOf(l.depDate || l.start), ymOf(stop)));
  const interest = r2(dep * (Math.pow(1 + (+s.depRate || 0) / 1200, mths) - 1));
  const ded = tot('deduction'), app = tot('applied'), ref = tot('refund'), top = tot('topup');
  const held = r2(dep + top + interest - ded - app - ref);
  let status = 'Held', cls = 'ok', dueBy = null;
  if (l.moveOut && l.moveOut < TODAY) {
    if (held <= 0.009) { status = 'Settled'; cls = 'muted'; }
    else { dueBy = addDays(l.moveOut, +s.refundDays || 14); const left = daysBetween(TODAY, dueBy); status = left < 0 ? 'Overdue ' + (-left) + 'd' : 'Refund due · ' + left + 'd left'; cls = left < 0 ? 'bad' : 'warn'; }
  } else if (l.moveOut) { status = 'Moving out ' + dL(l.moveOut); cls = 'warn'; }
  return { dep, interest, ded, app, ref, top, held, status, cls, dueBy, ev };
}
function lStatus(l) {
  if (l.moveOut && l.moveOut < TODAY) return ['Moved out', 'muted'];
  if (l.start > TODAY) return ['Starts ' + dL(l.start), 'muted'];
  if (l.moveOut) return ['Leaving ' + dL(l.moveOut), 'warn'];
  if (l.end && l.end < TODAY) return ['Month-to-month', 'warn'];
  if (l.end && daysBetween(TODAY, l.end) <= 90) return ['Ends ' + dL(l.end), 'warn'];
  return ['Active', 'ok'];
}

/* ---------- UI state ---------- */
let route = 'dashboard';
const ui = { ym: CUR, ltab: 'schedule', tq: '', tf: 'live', pym: CUR, rep: 'rentroll', mym: null, drawer: null };
const post = [];

function monthPicker(key, from) {
  const opts = months(from, CUR).reverse();
  if (!opts.includes(ui[key])) ui[key] = CUR;
  return `<div class="mpick"><button class="btn sm" data-act="mstep" data-k="${key}" data-n="-1" aria-label="Previous month">‹</button>
  <select data-act="mset" data-k="${key}" aria-label="Month">${opts.map(m => `<option value="${m}"${m === ui[key] ? ' selected' : ''}>${ymLL(m)}</option>`).join('')}</select>
  <button class="btn sm" data-act="mstep" data-k="${key}" data-n="1" aria-label="Next month">›</button></div>`;
}
const firstMonth = () => { let m = D.settings.ledgerStart; D.bills.forEach(b => { if (b.month < m) m = b.month; }); return m; };

/* ---------- dashboard ---------- */
function attention() {
  const items = [];
  D.leases.forEach(l => {
    const a = aging(l); const n = tName(l);
    if (a.d60 + a.d90 > 0) items.push({ ic: 'r', t: `${n} is ${a.d90 ? '90+' : '60+'} days in arrears`, s: money(a.total) + ' outstanding · ' + unitName(unit(l.unitId)), act: 'open', id: l.id, w: 1 });
    else if (a.d30 > 0) items.push({ ic: 'r', t: `${n} missed a payment`, s: money(a.total) + ' outstanding, oldest over 30 days', act: 'open', id: l.id, w: 2 });
    const d = depInfo(l);
    if (d.dueBy) items.push({ ic: d.cls === 'bad' ? 'r' : 'k', t: `Deposit refund for ${n}`, s: money(d.held) + ' incl. interest · due ' + dL(d.dueBy), act: 'go', id: 'deposits', w: d.cls === 'bad' ? 1 : 3 });
    if (isLive(l) && !l.moveOut && l.end) {
      const left = daysBetween(TODAY, l.end);
      if (left < 0) items.push({ ic: 'k', t: `${n}'s lease has expired`, s: 'Running month-to-month since ' + dL(l.end) + '. Renew or give notice.', act: 'open', id: l.id, w: 4 });
      else if (left <= 90) items.push({ ic: 'k', t: `${n}'s lease ends in ${left} days`, s: dL(l.end) + ' · send renewal offer', act: 'open', id: l.id, w: 4 });
    }
    const esc_ = isLive(l) && nextEscalation(l);
    if (esc_ && daysBetween(TODAY, esc_.date) <= 90 && (!l.end || esc_.date <= l.end)) items.push({ ic: '', t: `Rent escalation for ${n}`, s: dL(esc_.date) + ': ' + money(rentFor(l, CUR)) + ' → ' + money(esc_.rent) + ' (' + l.esc + '%)', act: 'open', id: l.id, w: 6 });
  });
  const bym = addYM(CUR, -1);
  D.properties.forEach(p => { if (!D.bills.some(b => b.propertyId === p.id && b.month === bym)) items.push({ ic: 'k', t: `${ymLL(bym)} municipal bill not captured`, s: p.name + ' · tenants cannot be recharged until it is', act: 'bill', id: p.id, w: 2 }); });
  D.units.forEach(u => { if (!leaseOfUnit(u.id)) items.push({ ic: '', t: unitName(u) + ' is vacant', s: 'No rent and the full municipal bill falls on you', act: 'go', id: 'properties', w: 5 }); });
  D.tickets.filter(t => t.status !== 'Done' && t.pri === 'Urgent').forEach(t => items.push({ ic: 'r', t: 'Urgent: ' + t.title, s: unitName(unit(t.unitId)) + ' · ' + t.status, act: 'go', id: 'maintenance', w: 1 }));
  return items.sort((a, b) => a.w - b.w);
}
function vDash() {
  const rows = D.leases.map(l => monthRow(l, CUR));
  const rent = sum(rows, r => r.rent), billed = sum(rows, r => r.rent + r.muni + r.adj), coll = sum(rows, r => r.pay);
  const arr = D.leases.map(l => ({ l, a: aging(l) })).filter(x => x.a.total > 0.009).sort((a, b) => b.a.total - a.a.total);
  const arrT = sum(arr, x => x.a.total);
  const deps = D.leases.filter(l => +l.deposit > 0).map(l => depInfo(l)).filter(d => d.status !== 'Settled');
  const occ = D.units.filter(u => leaseOfUnit(u.id)).length;
  const rate = billed ? Math.round(coll / billed * 100) : 0;
  const att = attention();
  post.push(drawChart);
  const lease30 = liveLeases().filter(l => l.end).sort((a, b) => a.end < b.end ? -1 : 1).slice(0, 5);
  return `
  <section class="kpis">
    <div class="kpi hot"><span>Billed for ${ymLL(CUR)}</span><b>${m0(billed)}</b><small>${m0(rent)} rent · ${m0(billed - rent)} recoveries</small></div>
    <div class="kpi"><span>Collected so far</span><b>${m0(coll)}</b><div class="bar" style="margin:6px 0 4px"><i style="width:${Math.min(rate, 100)}%"></i></div><small>${rate}% of this month's billing</small></div>
    <div class="kpi ${arrT > 0 ? 'alert' : ''}"><span>Arrears outstanding</span><b>${m0(arrT)}</b><small>${arr.length} tenant${arr.length === 1 ? '' : 's'} owe money</small></div>
    <div class="kpi"><span>Deposits held</span><b>${m0(sum(deps, d => d.held))}</b><small>incl. ${m0(sum(deps, d => d.interest))} interest</small></div>
    <div class="kpi"><span>Occupancy</span><b>${D.units.length ? Math.round(occ / D.units.length * 100) : 0}%</b><small>${occ} of ${D.units.length} units let</small></div>
  </section>
  <section class="g2">
    <div class="card grow"><header><div><h2>Billed vs collected</h2><p>Rent in advance plus municipal recoveries, by month</p></div>
      <div class="legend"><span><i style="background:var(--line2)"></i>Billed</span><span><i style="background:var(--red)"></i>Collected</span></div></header>
      <div class="fig" id="chart"><svg id="chartsvg" role="img" aria-label="Billed versus collected by month"></svg></div></div>
    <div class="card"><header><div><h2>Needs attention</h2><p>${att.length} item${att.length === 1 ? '' : 's'}</p></div></header>
      ${att.length ? `<ul class="alist">${att.slice(0, 8).map(i => `<li><span class="ic ${i.ic}">${i.ic === 'r' ? '!' : '•'}</span><div><p>${esc(i.t)}</p><small>${esc(i.s)}</small></div><button class="btn sm" data-act="${i.act}" data-id="${i.id}">${i.act === 'bill' ? 'Capture' : 'View'}</button></li>`).join('')}</ul>` : '<div class="empty">All clear. Nothing needs you today.</div>'}
    </div>
  </section>
  <section class="g2e">
    <div class="card"><header><div><h2>Who owes what</h2><p>Unpaid charges, oldest paid first</p></div><a class="btn sm" href="#reports" data-act="rep" data-id="aging">Aging report</a></header>
      ${arr.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Tenant</th><th class="n">Current</th><th class="n">31–60</th><th class="n">60+</th><th class="n">Total</th></tr></thead><tbody>
      ${arr.map(x => `<tr class="click" data-act="open" data-id="${x.l.id}"><td><span class="tname">${esc(tName(x.l))}</span><span class="sub">${esc(unitName(unit(x.l.unitId), 1))}</span></td><td class="n">${mz(x.a.cur)}</td><td class="n">${mz(x.a.d30)}</td><td class="n neg">${mz(x.a.d60 + x.a.d90)}</td><td class="n"><b>${money(x.a.total)}</b></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">No arrears. Every tenant is paid up.</div>'}
    </div>
    <div class="card"><header><div><h2>Lease calendar</h2><p>Next lease ends across the portfolio</p></div><button class="btn sm" data-act="rep" data-id="calendar">Full calendar</button></header>
      <div class="scroll"><table class="stack"><thead><tr><th>Tenant</th><th>Lease end</th><th class="n">Rent</th><th>Status</th></tr></thead><tbody>
      ${lease30.map(l => { const s = lStatus(l); return `<tr class="click" data-act="open" data-id="${l.id}"><td><span class="tname">${esc(tName(l))}</span><span class="sub">${esc(unitName(unit(l.unitId), 1))}</span></td><td class="nw">${dL(l.end)}</td><td class="n">${money(rentFor(l, CUR))}</td><td>${pill(s[0], s[1])}</td></tr>`; }).join('')}
      </tbody></table></div>
    </div>
  </section>`;
}
function drawChart() {
  const s = $('#chartsvg'); if (!s) return;
  const ms = months(addYM(CUR, -5) < D.settings.ledgerStart ? D.settings.ledgerStart : addYM(CUR, -5), CUR);
  const data = ms.map(m => { const rs = D.leases.map(l => monthRow(l, m)); return { m, b: sum(rs, r => r.rent + r.muni + r.adj), c: sum(rs, r => r.pay) }; });
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight; if (!W) return;
    const L = 56, R = 8, T = 22, B = 28, max = Math.max(1, ...data.map(d => Math.max(d.b, d.c)));
    const step = Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
    const top = Math.ceil(max / step) * step, y = v => T + (H - T - B) * (1 - v / top);
    const gw = (W - L - R) / data.length, bw = Math.min(34, gw * 0.3);
    let g = '';
    for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? Math.round(v / 1000) + 'k' : v}</text>`;
    data.forEach((d, i) => {
      const cx = L + gw * i + gw / 2;
      g += `<rect x="${cx - bw - 2}" y="${y(d.b)}" width="${bw}" height="${y(0) - y(d.b)}" rx="3" fill="var(--line2)"><title>Billed ${money(d.b)}</title></rect>`;
      g += `<rect x="${cx + 2}" y="${y(d.c)}" width="${bw}" height="${y(0) - y(d.c)}" rx="3" fill="var(--red)"><title>Collected ${money(d.c)}</title></rect>`;
      const pct = d.b ? Math.round(d.c / d.b * 100) : 0;
      if (W > 420) g += `<text x="${cx}" y="${Math.min(y(d.b), y(d.c)) - 6}" text-anchor="middle" style="font-weight:600;fill:var(--ink)">${pct}%</text>`;
      g += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${W < 420 ? MS[+d.m.slice(5) - 1].slice(0, 1) : ymL(d.m).slice(0, 3)}${d.m === CUR ? '*' : ''}</text>`;
    });
    s.innerHTML = g;
  };
  draw();
  if (window.ResizeObserver) { const chartRO = new ResizeObserver(draw); chartRO.observe(s); }
}

/* ---------- properties ---------- */
function houseArt(seed) {
  let s = seed * 7919 % 2147483647 || 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  let g = '<rect width="400" height="86" fill="#111113"/>';
  for (let i = 0; i < 9; i++) { const x = i * 46 + rnd() * 10 - 4, h = 30 + rnd() * 40, w = 36 + rnd() * 14; const red = i === 3 + (seed % 3);
    g += `<rect x="${x}" y="${86 - h}" width="${w}" height="${h}" fill="${red ? '#d71920' : (i % 2 ? '#26262b' : '#1b1b1f')}"/>`;
    if (rnd() > .45) g += `<path d="M${x - 3} ${86 - h} L${x + w / 2} ${86 - h - 14} L${x + w + 3} ${86 - h}Z" fill="${red ? '#a8121a' : '#303036'}"/>`;
    for (let r = 0; r < 3; r++) if (86 - h + 10 + r * 14 < 80) g += `<rect x="${x + 7}" y="${86 - h + 10 + r * 14}" width="7" height="6" fill="${rnd() > .55 ? '#f2f2f2' : '#3a3a40'}"/><rect x="${x + w - 14}" y="${86 - h + 10 + r * 14}" width="7" height="6" fill="${rnd() > .6 ? '#f2f2f2' : '#3a3a40'}"/>`;
  }
  return `<div class="photo" aria-hidden="true"><svg viewBox="0 0 400 86" preserveAspectRatio="xMidYMax slice">${g}</svg></div>`;
}
function vProps() {
  if (!D.properties.length) return `<div class="empty">No properties yet. <button class="btn pri sm" data-act="newProperty">Add your first property</button></div>`;
  return `<div class="row sp"><p class="note">${D.properties.length} properties · ${D.units.length} units · monthly rent roll <b>${money(sum(liveLeases(), l => rentFor(l, CUR)))}</b></p><button class="btn" data-act="newProperty">Add property</button></div>
  <div class="g3">${D.properties.map((p, pi) => {
    const us = unitsOf(p.id); const lb = D.bills.filter(b => b.propertyId === p.id).sort((a, b) => a.month < b.month ? 1 : -1)[0];
    const shareT = sum(us, u => u.share);
    return `<article class="card prop" id="p-${p.id}">${houseArt(pi + 3)}
    <header><div><h2>${esc(p.name)}</h2><p>${esc(p.address)}${p.city ? ', ' + esc(p.city) : ''}</p></div>
    <div class="row"><button class="btn sm" data-act="editProperty" data-id="${p.id}">Edit</button><button class="btn sm" data-act="addUnit" data-id="${p.id}">Add unit</button></div></header>
    <div class="meta"><span>Municipal acc <b>${esc(p.acc || '—')}</b></span><span>Erf <b>${esc(p.erf || '—')}</b></span><span>Type <b>${esc(p.type || '—')}</b></span>${p.owner ? `<span>Owner <b>${esc(p.owner)}</b></span>` : ''}</div>
    <div class="scroll"><table class="stack"><thead><tr><th>Unit</th><th>Tenant</th><th class="n">Rent</th><th class="n">Muni share</th><th class="n">Balance</th></tr></thead><tbody>
    ${us.map(u => { const l = leaseOfUnit(u.id); return `<tr${l ? ` class="click" data-act="open" data-id="${l.id}"` : ''}><td class="nw"><b>${esc(u.label)}</b><span class="sub">${u.beds ? esc(u.beds) + ' bed' : ''}</span></td>
      <td>${l ? `<span class="tname">${esc(tName(l))}</span><span class="sub">${pill(lStatus(l)[0], lStatus(l)[1])}</span>` : `${pill('Vacant', 'bad')} <button class="btn sm ghost" data-act="newTenant" data-id="${u.id}">Let unit</button>`}</td>
      <td class="n">${l ? money(rentFor(l, CUR)) : '—'}</td><td class="n">${esc(u.share)}% <button class="btn sm ghost" data-act="editUnit" data-id="${u.id}" aria-label="Edit unit ${esc(u.label)}">Edit</button></td>
      <td class="n ${l && balance(l) > 0 ? 'neg' : ''}">${l ? money(balance(l)) : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>
    ${Math.abs(shareT - 100) > 0.01 ? `<p class="callout" style="margin:10px 0 0">Unit shares add up to ${shareT}%. Set them to total 100% so the whole municipal bill is split.</p>` : ''}
    <footer><span>Last bill <b>${lb ? ymL(lb.month) + ' · ' + money(billTotal(lb)) : 'none captured'}</b></span>${lb ? `<span>Rates (yours) <b>${money(lb.rates)}</b></span><span>Recoverable <b>${money(recov(lb))}</b></span>` : ''}
    <button class="btn sm ghost" data-act="bill" data-id="${p.id}">Capture bill</button></footer></article>`; }).join('')}</div>`;
}

/* ---------- tenants ---------- */
function vTenants() {
  const f = ui.tf, q = ui.tq.toLowerCase();
  let ls = D.leases.slice();
  if (f === 'live') ls = ls.filter(isLive); else if (f === 'arrears') ls = ls.filter(l => balance(l) > 0.009);
  else if (f === 'ending') ls = ls.filter(l => isLive(l) && l.end && daysBetween(TODAY, l.end) <= 90); else if (f === 'past') ls = ls.filter(l => !isLive(l));
  if (q) ls = ls.filter(l => { const t = ten(l.tenantId) || {}; return [t.name, t.phone, t.email, l.ref, unitName(unit(l.unitId))].join(' ').toLowerCase().includes(q); });
  ls.sort((a, b) => tName(a).localeCompare(tName(b)));
  const tabs = [['live', 'Current'], ['arrears', 'In arrears'], ['ending', 'Ending soon'], ['past', 'Past'], ['all', 'All']];
  return `<div class="row sp"><div class="seg" role="tablist">${tabs.map(([k, t]) => `<button class="${f === k ? 'on' : ''}" data-act="tf" data-id="${k}">${t}</button>`).join('')}</div>
  <div class="row"><input id="tq" type="search" placeholder="Filter by name, unit, reference" value="${esc(ui.tq)}" style="width:260px" aria-label="Filter tenants"><button class="btn pri" data-act="newTenant">New tenant</button></div></div>
  <div class="card"><div class="scroll"><table class="stack"><thead><tr><th>Tenant</th><th>Property</th><th>Lease</th><th class="n">Rent</th><th class="n">Deposit</th><th class="n">Balance</th><th>Status</th></tr></thead><tbody>
  ${ls.map(l => { const t = ten(l.tenantId) || {}; const s = lStatus(l); const b = balance(l); return `<tr class="click" data-act="open" data-id="${l.id}">
    <td><span class="tname">${esc(t.name)}</span><span class="sub">${esc(t.phone || '')}</span></td><td>${esc(unitName(unit(l.unitId)))}<span class="sub">Ref ${esc(l.ref)}</span></td>
    <td class="nw">${dL(l.start)}<span class="sub">to ${l.end ? dL(l.end) : 'open-ended'}</span></td><td class="n">${money(rentFor(l, l.moveOut && l.moveOut < TODAY ? ymOf(l.moveOut) : CUR))}</td><td class="n">${money(l.deposit)}</td>
    <td class="n ${b > 0.009 ? 'neg' : ''}"><b>${money(b)}</b></td><td>${pill(s[0], s[1])}</td></tr>`; }).join('') || `<tr><td colspan="7"><div class="empty">No tenants match.</div></td></tr>`}
  </tbody></table></div></div>`;
}

/* ---------- tenant drawer ---------- */
function drawerHTML(l) {
  const t = ten(l.tenantId) || {}, u = unit(l.unitId), s = lStatus(l), d = depInfo(l), a = aging(l), es = entries(l);
  const ne = nextEscalation(l);
  return `<header class="dhead"><div style="flex:1"><h2>${esc(t.name)}</h2><p>${esc(unitName(u))} · Ref ${esc(l.ref)}</p><div style="margin-top:8px">${pill(s[0], s[1] === 'ok' ? 'dark' : s[1])}</div></div>
  <button class="btn sm noprint" data-act="print">Print</button><button class="x noprint" data-act="closeDrawer" aria-label="Close">×</button></header>
  <div class="dbody">
    <div class="kpis"><div class="kpi ${a.total > 0 ? 'alert' : ''}"><span>Balance owing</span><b>${money(balance(l))}</b><small>${a.d30 + a.d60 + a.d90 > 0 ? money(a.d30 + a.d60 + a.d90) + ' over 30 days' : balance(l) < 0 ? 'in credit' : 'nothing overdue'}</small></div>
    <div class="kpi"><span>Rent this month</span><b>${money(rentFor(l, CUR))}</b><small>${ne && isLive(l) ? 'Rises to ' + money(ne.rent) + ' on ' + dL(ne.date) : 'no escalation set'}</small></div>
    <div class="kpi"><span>Deposit held</span><b>${money(d.held)}</b><small>${esc(d.status)}</small></div></div>
    <div class="row noprint"><button class="btn pri" data-act="newPayment" data-id="${l.id}">Record payment</button><button class="btn" data-act="newAdj" data-id="${l.id}">Charge or credit</button>
    <button class="btn" data-act="editLease" data-id="${l.id}">Edit lease</button><button class="btn" data-act="editTenant" data-id="${t.id}">Edit tenant</button>
    ${isLive(l) && !l.moveOut ? `<button class="btn danger" data-act="moveOut" data-id="${l.id}">Move out</button>` : ''}<button class="btn ghost" data-act="copyStmt" data-id="${l.id}">Copy statement</button></div>
    <div class="card"><h3 style="margin-bottom:12px">Tenant and lease</h3><dl class="dl">
      ${[['Phone', t.phone], ['Email', t.email], ['ID / passport', t.idno], ['Employer', t.employer], ['Emergency contact', t.emergency],
        ['Lease', dL(l.start) + ' to ' + (l.end ? dL(l.end) : 'open-ended')], ['Base rent', money(l.rent) + (l.esc ? ' · +' + l.esc + '% a year' : '')],
        ['Deposit', money(l.deposit) + ' · received ' + dL(l.depDate)], ['Payment reference', l.ref], ['Notice period', (l.notice || 1) + ' month' + ((l.notice || 1) > 1 ? 's' : '')],
        ['Move-out', l.moveOut ? dL(l.moveOut) : '—'], ['Notes', t.notes]].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || '—')}</dd></div>`).join('')}
    </dl></div>
    <div class="card"><header><div><h3>Statement of account</h3><p>${esc(D.settings.company)} · from ${ymLL(D.settings.ledgerStart > ymOf(l.start) ? D.settings.ledgerStart : ymOf(l.start))} to ${dL(TODAY)}</p></div></header>
    <div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Description</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th><th class="noprint"></th></tr></thead><tbody>
    ${es.map(e => `<tr><td class="nw">${dL(e.date)}</td><td>${esc(e.desc)}</td><td class="n">${e.amt > 0 ? money(e.amt) : ''}</td><td class="n">${e.amt < 0 ? money(-e.amt) : ''}</td><td class="n ${e.bal > 0 ? '' : 'mute'}"><b>${money(e.bal)}</b></td>
      <td class="noprint">${e.type === 'pay' || e.type === 'adj' ? `<button class="btn sm ghost danger" data-act="del${e.type === 'pay' ? 'Pay' : 'Adj'}" data-id="${e.id}" aria-label="Delete">Delete</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">No transactions yet.</div></td></tr>'}
    </tbody></table></div></div>
    <div class="card"><h3 style="margin-bottom:10px">Deposit</h3><dl class="dl">
      ${[['Paid in', money(d.dep)], ['Interest at ' + D.settings.depRate + '%', money(d.interest)], ['Deductions', money(d.ded)], ['Applied to arrears', money(d.app)], ['Refunded', money(d.ref)], ['Held now', money(d.held)]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
    </dl>${d.ev.length ? `<ul class="alist" style="margin-top:8px">${d.ev.map(e => `<li><span class="ic">•</span><div><p>${esc(depLabel(e.type))} ${money(e.amount)}</p><small>${dL(e.date)} · ${esc(e.note || '')}</small></div><span></span></li>`).join('')}</ul>` : ''}</div>
  </div>`;
}
const depLabel = t => ({ deduction: 'Deduction', applied: 'Applied to arrears', refund: 'Refund paid', topup: 'Top-up received' }[t] || t);
function statementText(l) {
  const t = ten(l.tenantId) || {};
  return [D.settings.company + ' — Statement of account', t.name + ' · ' + unitName(unit(l.unitId)) + ' · Ref ' + l.ref, 'Date: ' + dL(TODAY), '',
    ...entries(l).map(e => [dL(e.date), e.desc, e.amt > 0 ? money(e.amt) : '', e.amt < 0 ? money(-e.amt) : '', money(e.bal)].join('\t')), '', 'Balance due: ' + money(balance(l))].join('\n');
}

/* ---------- general ledger ---------- */
function vLedger() {
  const ym = ui.ym;
  const rows = D.leases.map(l => monthRow(l, ym)).filter(r => r.open || r.rent || r.muni || r.adj || r.pay || r.close).sort((a, b) => tName(a.l).localeCompare(tName(b.l)));
  const T = k => sum(rows, r => r[k]);
  const bym = D.settings.muniTiming === 'same' ? ym : addYM(ym, -1);
  const head = `<div class="row sp">${monthPicker('ym', D.settings.ledgerStart)}
    <div class="seg">${[['schedule', 'Tenant schedule'], ['journal', 'Journal'], ['tb', 'Account totals']].map(([k, t]) => `<button class="${ui.ltab === k ? 'on' : ''}" data-act="ltab" data-id="${k}">${t}</button>`).join('')}</div>
    <button class="btn" data-act="csvLedger">Export CSV</button></div>
    <p class="note">Rent is charged on the 1st for <b>${ymLL(ym)}</b>, in advance. Municipal recoveries are the <b>${ymLL(bym)}</b> bill less property rates, split by each unit's share. Rates stay with the owner.</p>`;
  if (ui.ltab === 'schedule') return head + `
  <section class="kpis"><div class="kpi"><span>Opening balances</span><b>${money(T('open'))}</b></div><div class="kpi"><span>Rent charged</span><b>${money(T('rent'))}</b></div>
  <div class="kpi"><span>Municipal less rates</span><b>${money(T('muni'))}</b></div><div class="kpi"><span>Received</span><b>${money(T('pay'))}</b></div><div class="kpi hot"><span>Closing balances</span><b>${money(T('close'))}</b></div></section>
  <div class="card"><div class="scroll"><table class="stack"><thead><tr><th>Tenant</th><th class="n">Opening</th><th class="n">Rent</th><th class="n">Municipal less rates</th><th class="n">Other</th><th class="n">Received</th><th class="n">Closing</th></tr></thead><tbody>
  ${rows.map(r => `<tr class="click" data-act="open" data-id="${r.l.id}"><td><span class="tname">${esc(tName(r.l))}</span><span class="sub">${esc(unitName(unit(r.l.unitId), 1))}</span></td>
    <td class="n">${mz(r.open)}</td><td class="n">${mz(r.rent)}</td><td class="n">${mz(r.muni)}</td><td class="n">${mz(r.adj)}</td><td class="n">${mz(r.pay)}</td><td class="n ${r.close > 0.009 ? 'neg' : ''}"><b>${money(r.close)}</b></td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">No activity this month.</div></td></tr>'}
  </tbody><tfoot><tr><td>Total</td><td class="n" data-l="Opening">${money(T('open'))}</td><td class="n" data-l="Rent">${money(T('rent'))}</td><td class="n" data-l="Municipal">${money(T('muni'))}</td><td class="n" data-l="Other">${money(T('adj'))}</td><td class="n" data-l="Received">${money(T('pay'))}</td><td class="n" data-l="Closing">${money(T('close'))}</td></tr></tfoot></table></div></div>`;
  const J = journal(ym);
  if (ui.ltab === 'journal') return head + `<div class="card"><header><div><h2>Journal for ${ymLL(ym)}</h2><p>${J.lines.length} lines · debits ${money(J.dr)} · credits ${money(J.cr)} ${Math.abs(J.dr - J.cr) < 0.01 ? pill('Balanced', 'dark') : pill('Out of balance', 'bad')}</p></div></header>
  <div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Account</th><th>Narration</th><th class="n">Debit</th><th class="n">Credit</th></tr></thead><tbody>
  ${J.lines.map(x => `<tr><td class="nw">${dL(x.date)}</td><td><b>${esc(x.acc)}</b></td><td>${esc(x.desc)}</td><td class="n">${x.dr ? money(x.dr) : ''}</td><td class="n">${x.cr ? money(x.cr) : ''}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">No entries.</div></td></tr>'}
  </tbody><tfoot><tr><td colspan="3">Total</td><td class="n" data-l="Debit">${money(J.dr)}</td><td class="n" data-l="Credit">${money(J.cr)}</td></tr></tfoot></table></div></div>`;
  const accs = {}; J.lines.forEach(x => { const a = accs[x.acc] || (accs[x.acc] = { dr: 0, cr: 0 }); a.dr += x.dr; a.cr += x.cr; });
  const names = Object.keys(accs).sort((a, b) => ACC_ORDER(a) - ACC_ORDER(b) || a.localeCompare(b));
  return head + `<div class="card"><header><div><h2>Account totals for ${ymLL(ym)}</h2><p>Movements per account. Tenant accounts roll up into Debtors control.</p></div></header>
  <div class="scroll"><table class="stack"><thead><tr><th>Account</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Net</th></tr></thead><tbody>
  ${names.map(n => `<tr><td><b>${esc(n)}</b></td><td class="n">${mz(accs[n].dr)}</td><td class="n">${mz(accs[n].cr)}</td><td class="n">${money(accs[n].dr - accs[n].cr)}</td></tr>`).join('')}
  </tbody><tfoot><tr><td>Total</td><td class="n" data-l="Debit">${money(J.dr)}</td><td class="n" data-l="Credit">${money(J.cr)}</td><td class="n" data-l="Net">${money(J.dr - J.cr)}</td></tr></tfoot></table></div></div>`;
}
const ACC_ORDER = a => ['Bank', 'Deposit account', 'Debtors control', 'Rental income', 'Municipal recoveries', 'Sundry income', 'Damage recoveries', 'Rates and taxes', 'Municipal charges', 'Repairs and maintenance', 'Municipality payable', 'Tenant deposits held'].indexOf(a) + 1 || 99;
function journal(ym) {
  const lines = [], add = (date, acc, desc, dr, cr) => lines.push({ date, acc, desc, dr: r2(dr), cr: r2(cr) });
  D.leases.forEach(l => {
    const n = tName(l);
    entries(l).forEach(e => {
      if (e.ym !== ym || e.type === 'open') return;
      if (e.type === 'rent') { add(e.date, 'Debtors control', n + ' · ' + e.desc, e.amt, 0); add(e.date, 'Rental income', n + ' · ' + e.desc, 0, e.amt); }
      else if (e.type === 'muni') { add(e.date, 'Debtors control', n + ' · ' + e.desc, e.amt, 0); add(e.date, 'Municipal recoveries', n + ' · ' + e.desc, 0, e.amt); }
      else if (e.type === 'adj') { if (e.amt > 0) { add(e.date, 'Debtors control', n + ' · ' + e.desc, e.amt, 0); add(e.date, 'Sundry income', n + ' · ' + e.desc, 0, e.amt); } else { add(e.date, 'Sundry income', n + ' · ' + e.desc, -e.amt, 0); add(e.date, 'Debtors control', n + ' · ' + e.desc, 0, -e.amt); } }
      else if (e.type === 'pay') { add(e.date, 'Bank', n + ' · ' + e.desc, -e.amt, 0); add(e.date, 'Debtors control', n + ' · ' + e.desc, 0, -e.amt); }
      else if (e.type === 'dep') { add(e.date, 'Tenant deposits held', n + ' · deposit applied', -e.amt, 0); add(e.date, 'Debtors control', n + ' · deposit applied', 0, -e.amt); }
    });
    if (l.depDate && ymOf(l.depDate) === ym && +l.deposit) { add(l.depDate, 'Deposit account', n + ' · deposit received', +l.deposit, 0); add(l.depDate, 'Tenant deposits held', n + ' · deposit received', 0, +l.deposit); }
  });
  D.depEvents.forEach(e => {
    if (ymOf(e.date) !== ym) return; const n = tName(lease(e.leaseId) || {});
    if (e.type === 'refund') { add(e.date, 'Tenant deposits held', n + ' · deposit refunded', e.amount, 0); add(e.date, 'Deposit account', n + ' · deposit refunded', 0, e.amount); }
    if (e.type === 'deduction') { add(e.date, 'Tenant deposits held', n + ' · ' + (e.note || 'deduction'), e.amount, 0); add(e.date, 'Damage recoveries', n + ' · ' + (e.note || 'deduction'), 0, e.amount); }
    if (e.type === 'topup') { add(e.date, 'Deposit account', n + ' · deposit top-up', e.amount, 0); add(e.date, 'Tenant deposits held', n + ' · deposit top-up', 0, e.amount); }
  });
  D.bills.forEach(b => {
    if (b.month !== ym) return; const p = prop(b.propertyId) || {}; const d = endOf(ym);
    if (+b.rates) add(d, 'Rates and taxes', p.name + ' · rates ' + ymL(ym), b.rates, 0);
    if (recov(b)) add(d, 'Municipal charges', p.name + ' · services ' + ymL(ym), recov(b), 0);
    add(d, 'Municipality payable', p.name + ' · account ' + (p.acc || ''), 0, billTotal(b));
  });
  D.tickets.forEach(t => { if (t.status === 'Done' && +t.cost && ymOf(t.closed || t.opened) === ym) { add(t.closed || t.opened, 'Repairs and maintenance', t.title, t.cost, 0); add(t.closed || t.opened, 'Bank', (t.vendor || 'Supplier') + ' · ' + t.title, 0, t.cost); } });
  lines.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return { lines, dr: sum(lines, x => x.dr), cr: sum(lines, x => x.cr) };
}

/* ---------- municipal ---------- */
function vMuni() {
  if (!ui.mym) ui.mym = addYM(CUR, -1);
  const ym = ui.mym, cm = chargeMonthOf(ym);
  const rows = D.properties.map(p => {
    const b = D.bills.find(x => x.propertyId === p.id && x.month === ym);
    let charged = 0; if (b) D.leases.forEach(l => entries(l).forEach(e => { if (e.billId === b.id) charged += e.amt; }));
    return { p, b, charged: r2(charged) };
  });
  const got = rows.filter(r => r.b);
  const tot = k => sum(got, r => k === 'total' ? billTotal(r.b) : k === 'rec' ? recov(r.b) : r.b[k]);
  const pending = cm > CUR;
  return `<div class="row sp"><div class="row"><span class="mute">Bill for</span>${monthPicker('mym', firstMonth())}</div><button class="btn pri" data-act="newBill">Capture bill</button></div>
  <p class="note">The ${ymLL(ym)} bill is recharged to tenants on <b>${dL(cm + '-01')}</b> with ${ymLL(cm)} rent${pending ? ' (not yet charged)' : ''}. Tenants pay water, electricity, refuse, sewerage and other services; <b>rates stay with the owner</b>. Change the timing in Setup.</p>
  <section class="kpis"><div class="kpi"><span>Bills captured</span><b>${got.length} of ${rows.length}</b><small>${rows.length - got.length ? rows.length - got.length + ' still to capture' : 'all in'}</small></div>
  <div class="kpi"><span>Total of bills</span><b>${money(tot('total'))}</b></div><div class="kpi"><span>Rates (owner's cost)</span><b>${money(tot('rates'))}</b></div>
  <div class="kpi hot"><span>Recoverable from tenants</span><b>${money(tot('rec'))}</b></div><div class="kpi ${pending ? '' : 'alert'}"><span>${pending ? 'To recharge' : 'Not recovered'}</span><b>${money(pending ? tot('rec') : tot('rec') - sum(got, r => r.charged))}</b><small>${pending ? 'on ' + dL(cm + '-01') : 'vacant units and gaps'}</small></div></section>
  <div class="card"><div class="scroll"><table class="stack"><thead><tr><th>Property</th><th class="n">Rates</th><th class="n">Water</th><th class="n">Electricity</th><th class="n">Refuse</th><th class="n">Sewerage</th><th class="n">Other</th><th class="n">Total</th><th class="n">Less rates</th><th>Recharged</th><th></th></tr></thead><tbody>
  ${rows.map(({ p, b, charged }) => b ? `<tr><td><span class="tname">${esc(p.name)}</span><span class="sub">Acc ${esc(p.acc || '—')}${b.ref ? ' · ' + esc(b.ref) : ''}</span></td>
    <td class="n">${money(b.rates)}</td><td class="n">${mz(b.water)}</td><td class="n">${mz(b.elec)}</td><td class="n">${mz(b.refuse)}</td><td class="n">${mz(b.sewer)}</td><td class="n">${mz(b.other)}</td><td class="n"><b>${money(billTotal(b))}</b></td><td class="n"><b>${money(recov(b))}</b></td>
    <td>${pending ? pill('On ' + dL(cm + '-01'), 'muted') : Math.abs(charged - recov(b)) < 0.01 ? pill('Fully recharged', 'dark') : pill(money(charged) + ' recharged', 'warn')}</td>
    <td class="nw"><button class="btn sm" data-act="editBill" data-id="${b.id}">Edit</button></td></tr>`
    : `<tr><td><span class="tname">${esc(p.name)}</span><span class="sub">Acc ${esc(p.acc || '—')}</span></td><td colspan="9">${pill('Not captured', 'bad')}</td><td><button class="btn sm pri" data-act="bill" data-id="${p.id}" data-m="${ym}">Capture</button></td></tr>`).join('')}
  </tbody></table></div></div>
  <div class="card"><header><div><h2>Six-month trend</h2><p>Recoverable services per property, ${ymL(addYM(ym, -5))} to ${ymL(ym)}</p></div></header>
  <div class="scroll"><table class="stack"><thead><tr><th>Property</th>${months(addYM(ym, -5), ym).map(m => `<th class="n">${ymL(m)}</th>`).join('')}</tr></thead><tbody>
  ${D.properties.map(p => `<tr><td class="tname">${esc(p.name)}</td>${months(addYM(ym, -5), ym).map(m => { const b = D.bills.find(x => x.propertyId === p.id && x.month === m); return `<td class="n">${b ? m0(recov(b)) : '<span class="red">missing</span>'}</td>`; }).join('')}</tr>`).join('')}
  </tbody></table></div></div>`;
}

/* ---------- payments ---------- */
function vPay() {
  const ym = ui.pym; const ps = D.payments.filter(p => ymOf(p.date) === ym).sort((a, b) => a.date < b.date ? 1 : -1);
  const rows = D.leases.map(l => monthRow(l, ym));
  const due = sum(rows, r => r.rent + r.muni + r.adj), got = sum(ps, p => p.amount);
  const unpaid = D.leases.filter(isLive).filter(l => !ps.some(p => p.leaseId === l.id) && balance(l) > 0.009);
  return `<div class="row sp">${monthPicker('pym', D.settings.ledgerStart)}<button class="btn pri" data-act="newPayment">Record payment</button></div>
  <section class="kpis"><div class="kpi hot"><span>Charged in ${ymLL(ym)}</span><b>${money(due)}</b></div><div class="kpi"><span>Received</span><b>${money(got)}</b><small>${ps.length} payment${ps.length === 1 ? '' : 's'}</small></div>
  <div class="kpi ${unpaid.length && ym === CUR ? 'alert' : ''}"><span>No payment yet</span><b>${ym === CUR ? unpaid.length : '—'}</b><small>${ym === CUR ? unpaid.map(l => tName(l).split(' ')[0]).join(', ') || 'everyone has paid' : 'current month only'}</small></div></section>
  <section class="g2"><div class="card"><header><div><h2>Receipts</h2><p>${ymLL(ym)}</p></div></header>
  <div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Tenant</th><th>Method</th><th>Reference</th><th class="n">Amount</th><th></th></tr></thead><tbody>
  ${ps.map(p => { const l = lease(p.leaseId) || {}; return `<tr><td class="nw">${dL(p.date)}</td><td><span class="tname">${esc(tName(l))}</span><span class="sub">${esc(unitName(unit(l.unitId), 1))}</span></td><td>${esc(p.method)}</td><td>${esc(p.ref || '—')}</td><td class="n"><b>${money(p.amount)}</b></td><td><button class="btn sm ghost danger" data-act="delPay" data-id="${p.id}">Delete</button></td></tr>`; }).join('') || '<tr><td colspan="6"><div class="empty">No payments recorded this month.</div></td></tr>'}
  </tbody></table></div></div>
  <div class="card"><header><div><h2>Match a bank statement</h2><p>Paste lines as date, amount, reference. Each lease has its own payment reference.</p></div></header>
  <label for="bank">Statement lines</label><textarea id="bank" placeholder="${esc(TODAY)}, 10260.00, ${esc((D.leases[0] || {}).ref || 'OAK1-NKOSI')}">${esc(ui.bank || '')}</textarea>
  <div class="row" style="margin-top:10px"><button class="btn dark" data-act="matchBank">Match</button><span class="note">References are matched to tenants automatically.</span></div><div id="bankres" style="margin-top:12px">${ui.bankres || ''}</div></div></section>`;
}
function matchBank() {
  const txt = $('#bank').value; ui.bank = txt; const ok = [], bad = [];
  txt.split(/\n/).map(s => s.trim()).filter(Boolean).forEach(line => {
    const parts = line.split(/[,;\t]/).map(s => s.trim());
    const date = parts.find(x => /^\d{4}-\d{2}-\d{2}$/.test(x)); const amt = parts.map(x => +x.replace(/[^\d.-]/g, '')).find((x, i) => parts[i] && /\d/.test(parts[i]) && !/^\d{4}-\d{2}-\d{2}$/.test(parts[i]) && x > 0);
    const rest = parts.filter(x => x !== date && !(/^[R\s\d.,-]+$/.test(x))).join(' ').toUpperCase();
    const l = D.leases.find(l => rest.includes((l.ref || '').toUpperCase())) || D.leases.find(l => rest.includes((tName(l).split(' ').pop() || '').toUpperCase()));
    if (date && amt && l) ok.push({ date, amt, l, ref: rest }); else bad.push(line);
  });
  ui.pending = ok;
  ui.bankres = (ok.length ? `<table><tbody>${ok.map(o => `<tr><td class="nw">${dL(o.date)}</td><td>${esc(tName(o.l))}</td><td class="n">${money(o.amt)}</td></tr>`).join('')}</tbody></table><button class="btn pri" style="margin-top:10px" data-act="postBank">Post ${ok.length} payment${ok.length === 1 ? '' : 's'}</button>` : '')
    + (bad.length ? `<p class="callout" style="margin-top:10px">${bad.length} line${bad.length === 1 ? '' : 's'} not matched: ${bad.map(esc).join(' · ')}</p>` : '');
  $('#bankres').innerHTML = ui.bankres;
}

/* ---------- deposits ---------- */
function vDeps() {
  const ls = D.leases.filter(l => +l.deposit > 0).map(l => ({ l, d: depInfo(l) })).sort((a, b) => (a.d.dueBy ? 0 : 1) - (b.d.dueBy ? 0 : 1) || tName(a.l).localeCompare(tName(b.l)));
  const open = ls.filter(x => x.d.status !== 'Settled');
  const due = ls.filter(x => x.d.dueBy);
  return `<section class="kpis"><div class="kpi hot"><span>Deposits held</span><b>${money(sum(open, x => x.d.held))}</b><small>${open.length} deposits in trust</small></div>
  <div class="kpi"><span>Interest accrued</span><b>${money(sum(open, x => x.d.interest))}</b><small>at ${D.settings.depRate}% a year, monthly</small></div>
  <div class="kpi ${due.length ? 'alert' : ''}"><span>Refunds due</span><b>${money(sum(due, x => x.d.held))}</b><small>${due.length} tenant${due.length === 1 ? '' : 's'} moved out</small></div>
  <div class="kpi"><span>Deposit cover</span><b>${(() => { const r = sum(liveLeases(), l => rentFor(l, CUR)); return r ? (sum(open.filter(x => isLive(x.l)), x => x.d.held) / r).toFixed(1) + '×' : '—'; })()}</b><small>months of rent held</small></div></section>
  <p class="callout">South Africa's Rental Housing Act requires deposits to be kept in an interest-bearing account, with the interest owed to the tenant. After move-out the balance is refunded within about 7 days if nothing is owed, 14 days after restoration if there are deductions, or 21 days if the tenant missed the joint inspection. Your refund period is set to <b>${D.settings.refundDays} days</b> in Setup.</p>
  <div class="card"><div class="scroll"><table class="stack"><thead><tr><th>Tenant</th><th>Received</th><th class="n">Deposit</th><th class="n">Interest</th><th class="n">Deductions</th><th class="n">Held now</th><th>Status</th><th></th></tr></thead><tbody>
  ${ls.map(({ l, d }) => `<tr><td><button class="btn ghost sm" style="padding:0;min-height:0" data-act="open" data-id="${l.id}"><span class="tname">${esc(tName(l))}</span></button><span class="sub">${esc(unitName(unit(l.unitId), 1))}</span></td>
    <td class="nw">${dL(l.depDate)}</td><td class="n">${money(d.dep + d.top)}</td><td class="n">${money(d.interest)}</td><td class="n">${mz(d.ded + d.app)}</td><td class="n"><b>${money(d.held)}</b></td>
    <td>${pill(d.status, d.cls)}${d.dueBy ? `<span class="sub">by ${dL(d.dueBy)}</span>` : ''}</td>
    <td class="nw">${d.held > 0.009 ? `<button class="btn sm" data-act="depEv" data-id="${l.id}">Record</button>` : ''}${d.dueBy ? ` <button class="btn sm pri" data-act="depSettle" data-id="${l.id}">Settle</button>` : ''}</td></tr>`).join('')}
  </tbody></table></div></div>`;
}

/* ---------- maintenance ---------- */
function vMaint() {
  const cols = ['Open', 'In progress', 'Done'];
  const pc = { Urgent: 'bad', High: 'warn', Normal: 'ok', Low: 'muted' };
  return `<div class="row sp"><p class="note">${D.tickets.filter(t => t.status !== 'Done').length} open jobs · ${money(sum(D.tickets.filter(t => t.status !== 'Done'), t => t.cost))} quoted</p><button class="btn pri" data-act="newTicket">Log maintenance</button></div>
  <div class="kan">${cols.map(c => { const ts = D.tickets.filter(t => t.status === c).sort((a, b) => ['Urgent', 'High', 'Normal', 'Low'].indexOf(a.pri) - ['Urgent', 'High', 'Normal', 'Low'].indexOf(b.pri)); return `<div class="col"><h3>${c}<span class="mute">${ts.length}</span></h3>
  ${ts.map(t => `<div class="tk"><div class="row sp">${pill(t.pri, pc[t.pri] || 'ok')}<small>${dL(t.opened)}</small></div><p>${esc(t.title)}</p><small>${esc(unitName(unit(t.unitId)))}${t.vendor ? ' · ' + esc(t.vendor) : ''}${+t.cost ? ' · ' + money(t.cost) : ''}</small>
  ${t.charged ? '<small>Recharged to tenant</small>' : ''}
  <div class="row">${c !== 'Done' ? `<button class="btn sm dark" data-act="tkMove" data-id="${t.id}">${c === 'Open' ? 'Start' : 'Complete'}</button>` : `<button class="btn sm" data-act="tkBack" data-id="${t.id}">Reopen</button>`}
  <button class="btn sm" data-act="editTicket" data-id="${t.id}">Edit</button>${+t.cost && !t.charged && leaseOfUnit(t.unitId) ? `<button class="btn sm ghost" data-act="tkCharge" data-id="${t.id}">Charge tenant</button>` : ''}</div></div>`).join('') || '<div class="empty">Nothing here</div>'}</div>`; }).join('')}</div>`;
}

/* ---------- reports ---------- */
function reportData(k) {
  if (k === 'rentroll') {
    const head = ['Property', 'Unit', 'Tenant', 'Rent now', 'Escalation', 'Next rent', 'Lease end', 'Deposit'];
    const rows = D.units.map(u => { const l = leaseOfUnit(u.id); const ne = l && nextEscalation(l); const p = prop(u.propertyId) || {};
      return l ? [p.name, u.label, tName(l), money(rentFor(l, CUR)), l.esc ? l.esc + '% · ' + (ne ? dL(ne.date) : '') : 'none', ne ? money(ne.rent) : '—', l.end ? dL(l.end) : 'open', money(l.deposit)] : [p.name, u.label, 'Vacant', '—', '—', '—', '—', '—']; });
    return { head, rows, num: [3, 5, 7], foot: ['Total', '', D.units.filter(u => leaseOfUnit(u.id)).length + ' let', money(sum(liveLeases(), l => rentFor(l, CUR))), '', '', '', money(sum(liveLeases(), l => l.deposit))] };
  }
  if (k === 'aging') {
    const head = ['Tenant', 'Unit', 'Current', '31–60 days', '61–90 days', '90+ days', 'Total'];
    const a = D.leases.map(l => ({ l, a: aging(l) })).filter(x => x.a.total > 0.009);
    return { head, rows: a.map(({ l, a }) => [tName(l), unitName(unit(l.unitId), 1), money(a.cur), money(a.d30), money(a.d60), money(a.d90), money(a.total)]), num: [2, 3, 4, 5, 6],
      foot: ['Total', '', ...['cur', 'd30', 'd60', 'd90', 'total'].map(k => money(sum(a, x => x.a[k])))] };
  }
  if (k === 'income') {
    const from = D.settings.ledgerStart; const head = ['Property', 'Rent charged', 'Recoveries', 'Rates', 'Municipal services', 'Repairs', 'Net income', 'Collected'];
    const rows = D.properties.map(p => {
      const ls = D.leases.filter(l => (unit(l.unitId) || {}).propertyId === p.id);
      let rent = 0, rec = 0, coll = 0; ls.forEach(l => entries(l).forEach(e => { if (e.ym < from || e.ym > CUR) return; if (e.type === 'rent') rent += e.amt; if (e.type === 'muni') rec += e.amt; if (e.type === 'pay') coll -= e.amt; }));
      const bs = D.bills.filter(b => b.propertyId === p.id && b.month >= addYM(from, -1) && b.month <= CUR);
      const rates = sum(bs, b => b.rates), svc = sum(bs, b => recov(b));
      const rep = sum(D.tickets.filter(t => t.status === 'Done' && (unit(t.unitId) || {}).propertyId === p.id), t => t.cost);
      return [p.name, rent, rec, rates, svc, rep, rent + rec - rates - svc - rep, coll];
    });
    const tot = [1, 2, 3, 4, 5, 6, 7].map(i => sum(rows, r => r[i]));
    return { head, rows: rows.map(r => [r[0], ...r.slice(1).map(money)]), num: [1, 2, 3, 4, 5, 6, 7], foot: ['Total', ...tot.map(money)], note: 'From ' + ymLL(from) + ' to ' + ymLL(CUR) + '. Municipal bills from ' + ymLL(addYM(from, -1)) + ' are included because they are recharged a month later.' };
  }
  const ev = [];
  liveLeases().forEach(l => {
    if (l.end) ev.push([l.end, tName(l), unitName(unit(l.unitId), 1), l.end < TODAY ? 'Lease expired, month-to-month' : 'Lease ends', '']);
    const ne = nextEscalation(l); if (ne) ev.push([ne.date, tName(l), unitName(unit(l.unitId), 1), 'Rent escalates ' + l.esc + '%', money(ne.rent)]);
    if (l.moveOut) ev.push([l.moveOut, tName(l), unitName(unit(l.unitId), 1), 'Move-out', '']);
  });
  D.leases.forEach(l => { const d = depInfo(l); if (d.dueBy) ev.push([d.dueBy, tName(l), unitName(unit(l.unitId), 1), 'Deposit refund deadline', money(d.held)]); });
  ev.sort((a, b) => a[0] < b[0] ? -1 : 1);
  return { head: ['Date', 'Tenant', 'Unit', 'Event', 'Amount'], rows: ev.filter(e => e[0] <= addDays(TODAY, 365)).map(e => [dL(e[0]), ...e.slice(1)]), num: [4] };
}
function vReports() {
  const k = ui.rep, R = reportData(k);
  const tabs = [['rentroll', 'Rent roll'], ['aging', 'Arrears aging'], ['income', 'Income by property'], ['calendar', 'Lease calendar']];
  return `<div class="row sp"><div class="seg">${tabs.map(([a, t]) => `<button class="${k === a ? 'on' : ''}" data-act="rep" data-id="${a}">${t}</button>`).join('')}</div><div class="row"><button class="btn" data-act="csvReport">Export CSV</button><button class="btn" data-act="print">Print</button></div></div>
  ${R.note ? `<p class="note">${esc(R.note)}</p>` : ''}
  <div class="card"><div class="scroll"><table class="stack"><thead><tr>${R.head.map((h, i) => `<th class="${R.num.includes(i) ? 'n' : ''}">${h}</th>`).join('')}</tr></thead><tbody>
  ${R.rows.map(r => `<tr>${r.map((c, i) => `<td class="${R.num.includes(i) ? 'n' : ''}${i === 0 ? ' tname' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${R.head.length}"><div class="empty">Nothing to report.</div></td></tr>`}
  </tbody>${R.foot ? `<tfoot><tr>${R.foot.map((c, i) => `<td class="${R.num.includes(i) ? 'n' : ''}" data-l="${esc(R.head[i])}">${esc(c)}</td>`).join('')}</tr></tfoot>` : ''}</table></div></div>`;
}

/* ---------- setup ---------- */
function vSetup() {
  const s = D.settings;
  return `<section class="g2e"><div class="card"><header><h2>Business settings</h2></header><form id="setf" class="fgrid" style="padding:0">
  <div class="full"><label for="s_company">Business name on statements</label><input id="s_company" value="${esc(s.company)}"></div>
  <div><label for="s_cur">Currency symbol</label><input id="s_cur" value="${esc(s.cur)}"></div>
  <div><label for="s_ledgerStart">Books start month</label><input id="s_ledgerStart" type="month" value="${esc(s.ledgerStart)}"></div>
  <div class="full"><label for="s_muniTiming">When to recharge the municipal bill</label><select id="s_muniTiming"><option value="following"${s.muniTiming === 'following' ? ' selected' : ''}>Following month (bill arrives after month-end)</option><option value="same"${s.muniTiming === 'same' ? ' selected' : ''}>Same month as the bill</option></select></div>
  <div><label for="s_depRate">Deposit interest, % a year</label><input id="s_depRate" type="number" step="0.01" value="${esc(s.depRate)}"></div>
  <div><label for="s_refundDays">Deposit refund period, days</label><input id="s_refundDays" type="number" value="${esc(s.refundDays)}"></div>
  <div class="full"><label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input id="s_prorate" type="checkbox" style="width:20px;min-height:20px"${s.prorate ? ' checked' : ''}>Pro-rate the first month's rent when a lease starts mid-month</label></div>
  <div class="mfoot"><button class="btn pri" type="submit">Save settings</button></div></form></div>
  <div class="card"><header><h2>Your data</h2></header><p class="note">This prototype keeps everything in this browser. Copy a backup to keep it safe or move it to another device.</p>
  <div class="row" style="margin:12px 0"><button class="btn dark" data-act="backup">Copy backup</button><button class="btn" data-act="restore">Restore from backup</button></div>
  <div class="row"><button class="btn" data-act="resetDemo">Reload sample portfolio</button><button class="btn danger" data-act="wipe">Start with empty books</button></div>
  <p class="note" style="margin-top:14px">Counts: ${D.properties.length} properties, ${D.units.length} units, ${D.tenants.length} tenants, ${D.payments.length} payments, ${D.bills.length} municipal bills.</p></div></section>`;
}

/* ---------- forms ---------- */
let formSave = null;
function openForm({ title, fields, submit = 'Save', onSave, extra = '' }) {
  const f = x => {
    const id = 'f_' + x.k, v = x.val ?? '';
    let inp;
    if (x.type === 'select') inp = `<select id="${id}">${x.opts.map(([a, b]) => `<option value="${esc(a)}"${String(a) === String(v) ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
    else if (x.type === 'textarea') inp = `<textarea id="${id}">${esc(v)}</textarea>`;
    else inp = `<input id="${id}" type="${x.type || 'text'}" value="${esc(v)}"${x.step ? ` step="${x.step}"` : x.type === 'number' ? ' step="0.01"' : ''}${x.req ? ' required' : ''}>`;
    return `<div class="${x.full ? 'full' : ''}"><label for="${id}">${esc(x.label)}${x.req ? ' *' : ''}</label>${inp}${x.hint ? `<div class="hint">${esc(x.hint)}</div>` : ''}</div>`;
  };
  $('#modal').innerHTML = `<header><h2 id="mt">${esc(title)}</h2><button class="x" data-act="closeModal" aria-label="Close">×</button></header>
  <form id="mf" class="fgrid" novalidate>${extra}${fields.map(f).join('')}<p class="ferr" id="ferr" hidden></p><div class="mfoot"><button type="button" class="btn" data-act="closeModal">Cancel</button><button class="btn pri" type="submit">${esc(submit)}</button></div></form>`;
  $('#mov').hidden = false;
  formSave = () => {
    const v = {}; let miss = null;
    fields.forEach(x => { const el = $('#f_' + x.k); let val = el.value.trim(); if (x.type === 'number') val = val === '' ? '' : +val; v[x.k] = val; if (x.req && (val === '' || val == null) && !miss) miss = x.label; });
    if (miss) return miss + ' is required.';
    return onSave(v);
  };
  const first = $('#mf input,#mf select,#mf textarea'); if (first) first.focus();
}
function closeModal() { $('#mov').hidden = true; $('#modal').innerHTML = ''; formSave = null; }
const leaseOpts = (all) => D.leases.filter(l => all || isLive(l) || balance(l) > 0.009).sort((a, b) => tName(a).localeCompare(tName(b))).map(l => [l.id, tName(l) + ' — ' + unitName(unit(l.unitId), 1) + (isLive(l) ? '' : ' (moved out)')]);
const unitOpts = (vacantOnly, keep) => D.units.filter(u => !vacantOnly || !leaseOfUnit(u.id) || u.id === keep).map(u => [u.id, unitName(u, 1) + (leaseOfUnit(u.id) ? '' : ' (vacant)')]);

function commit(msg, fn) {
  const prev = JSON.stringify(D); fn(); save(); render();
  toast(msg, () => { D = JSON.parse(prev); save(); render(); toast('Undone'); });
}
let tT = null;
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button id="undo">Undo</button>' : ''}`;
  t.classList.add('show'); if (undo) $('#undo').onclick = () => { t.classList.remove('show'); undo(); };
  clearTimeout(tT); tT = setTimeout(() => t.classList.remove('show'), undo ? 7000 : 3000);
}
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg || 'Copied to clipboard'); } catch (e) { openForm({ title: 'Copy this text', fields: [{ k: 'txt', label: 'Select all and copy', type: 'textarea', val: text, full: true }], submit: 'Done', onSave: () => null }); } }
function csv(head, rows, name) {
  const q = c => /[",\n]/.test(String(c)) ? '"' + String(c).replace(/"/g, '""') + '"' : String(c);
  const txt = [head, ...rows].map(r => r.map(q).join(',')).join('\n');
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = name + '.csv'; document.body.appendChild(a); a.click(); a.remove(); } catch (e) {}
  copy(txt, 'CSV downloaded and copied to clipboard');
}

const A = {
  go: d => { location.hash = d.id; },
  open: d => { ui.drawer = d.id; renderDrawer(); },
  closeDrawer: () => { ui.drawer = null; renderDrawer(); },
  closeModal,
  print: () => { try { window.print(); } catch (e) { toast('Printing works once the site is hosted'); } },
  mstep: d => { const k = d.k; const sel = $(`select[data-k="${k}"]`); const opts = [...sel.options].map(o => o.value); const nv = addYM(ui[k], +d.n); if (opts.includes(nv)) { ui[k] = nv; render(); } },
  ltab: d => { ui.ltab = d.id; render(); },
  tf: d => { ui.tf = d.id; render(); },
  rep: d => { ui.rep = d.id; if (route !== 'reports') location.hash = 'reports'; else render(); },
  newPayment: d => {
    const l = d.id && lease(d.id);
    openForm({ title: 'Record a payment', submit: 'Record payment', fields: [
      { k: 'leaseId', label: 'Tenant', type: 'select', opts: leaseOpts(), val: l ? l.id : '', full: true },
      { k: 'date', label: 'Date received', type: 'date', val: TODAY, req: 1 }, { k: 'amount', label: 'Amount', type: 'number', val: l ? Math.max(0, balance(l)) || '' : '', req: 1, hint: l ? 'Balance owing ' + money(balance(l)) : '' },
      { k: 'method', label: 'Method', type: 'select', opts: ['EFT', 'Debit order', 'Cash deposit', 'Card', 'Cash'].map(x => [x, x]), val: 'EFT' }, { k: 'ref', label: 'Bank reference', val: l ? l.ref : '' }],
      onSave: v => { if (!(v.amount > 0)) return 'Enter an amount above zero.'; commit('Payment recorded for ' + tName(lease(v.leaseId)), () => D.payments.push({ id: uid('p'), ...v })); } });
  },
  newAdj: d => {
    const l = d.id && lease(d.id);
    openForm({ title: 'Charge or credit a tenant', submit: 'Post', fields: [
      { k: 'leaseId', label: 'Tenant', type: 'select', opts: leaseOpts(1), val: l ? l.id : '', full: true },
      { k: 'kind', label: 'Type', type: 'select', opts: [['charge', 'Charge (tenant owes more)'], ['credit', 'Credit (tenant owes less)']] }, { k: 'date', label: 'Date', type: 'date', val: TODAY, req: 1 },
      { k: 'desc', label: 'Description', val: 'Late payment fee', req: 1, full: true }, { k: 'amount', label: 'Amount', type: 'number', req: 1 }],
      onSave: v => { if (!(v.amount > 0)) return 'Enter an amount above zero.'; commit('Posted to ' + tName(lease(v.leaseId)), () => D.adjustments.push({ id: uid('a'), leaseId: v.leaseId, date: v.date, desc: v.desc, amount: v.kind === 'credit' ? -v.amount : v.amount })); } });
  },
  delPay: d => commit('Payment deleted', () => { D.payments = D.payments.filter(p => p.id !== d.id); }),
  delAdj: d => commit('Entry deleted', () => { D.adjustments = D.adjustments.filter(p => p.id !== d.id); }),
  newTenant: d => {
    if (!D.units.length) { toast('Add a property first'); return; }
    const vac = unitOpts(true); if (!vac.length) { toast('Every unit is let. Add a unit or move a tenant out first.'); return; }
    openForm({ title: 'New tenant and lease', submit: 'Create lease', fields: [
      { k: 'name', label: 'Full name', req: 1, full: true }, { k: 'phone', label: 'Phone' }, { k: 'email', label: 'Email', type: 'email' }, { k: 'idno', label: 'ID or passport number' }, { k: 'employer', label: 'Employer' },
      { k: 'unitId', label: 'Unit', type: 'select', opts: vac, val: d.id || '', full: true }, { k: 'start', label: 'Lease start', type: 'date', req: 1, val: addYM(CUR, 1) + '-01' }, { k: 'end', label: 'Lease end', type: 'date', val: endOf(addYM(CUR, 12)) },
      { k: 'rent', label: 'Monthly rent', type: 'number', req: 1 }, { k: 'esc', label: 'Annual escalation %', type: 'number', val: 8 }, { k: 'deposit', label: 'Deposit', type: 'number', hint: 'Often one to two months\' rent' }, { k: 'depDate', label: 'Deposit received on', type: 'date', val: TODAY },
      { k: 'opening', label: 'Balance brought forward', type: 'number', val: 0, hint: 'Only for an existing tenant who owes from before your books start' }, { k: 'notes', label: 'Notes', type: 'textarea', full: true }],
      onSave: v => {
        if (v.end && v.end < v.start) return 'The lease must end after it starts.';
        const t = { id: uid('t'), name: v.name, phone: v.phone, email: v.email, idno: v.idno, employer: v.employer, notes: v.notes };
        const u = unit(v.unitId); const p = prop(u.propertyId);
        const l = { id: uid('l'), tenantId: t.id, unitId: v.unitId, start: v.start, end: v.end, rent: +v.rent, esc: +v.esc || 0, deposit: +v.deposit || 0, depDate: v.depDate, opening: +v.opening || 0, notice: 1,
          ref: ((p.name.replace(/[^A-Za-z]/g, '').slice(0, 3) + (unitsOf(p.id).length > 1 ? u.label.replace(/\W/g, '').slice(-1) : '')) + '-' + v.name.split(' ').pop().replace(/\W/g, '')).toUpperCase() };
        commit('Lease created for ' + v.name, () => { D.tenants.push(t); D.leases.push(l); }); ui.drawer = l.id; renderDrawer();
      } });
  },
  editTenant: d => { const t = ten(d.id); openForm({ title: 'Edit tenant', fields: ['name', 'phone', 'email', 'idno', 'employer', 'emergency'].map(k => ({ k, label: { name: 'Full name', phone: 'Phone', email: 'Email', idno: 'ID or passport', employer: 'Employer', emergency: 'Emergency contact' }[k], val: t[k], req: k === 'name', full: k === 'name' })).concat([{ k: 'notes', label: 'Notes', type: 'textarea', val: t.notes, full: true }]),
    onSave: v => commit('Tenant updated', () => Object.assign(t, v)) }); },
  editLease: d => { const l = lease(d.id); openForm({ title: 'Edit lease · ' + tName(l), fields: [
    { k: 'unitId', label: 'Unit', type: 'select', opts: unitOpts(true, l.unitId), val: l.unitId, full: true }, { k: 'start', label: 'Start', type: 'date', val: l.start, req: 1 }, { k: 'end', label: 'End', type: 'date', val: l.end },
    { k: 'rent', label: 'Base rent (first year)', type: 'number', val: l.rent, req: 1, hint: 'Escalations are applied on each anniversary' }, { k: 'esc', label: 'Annual escalation %', type: 'number', val: l.esc },
    { k: 'deposit', label: 'Deposit', type: 'number', val: l.deposit }, { k: 'depDate', label: 'Deposit received', type: 'date', val: l.depDate }, { k: 'ref', label: 'Payment reference', val: l.ref }, { k: 'notice', label: 'Notice period, months', type: 'number', val: l.notice || 1, step: 1 },
    { k: 'opening', label: 'Balance brought forward', type: 'number', val: l.opening || 0 }, { k: 'moveOut', label: 'Move-out date', type: 'date', val: l.moveOut || '' }],
    onSave: v => commit('Lease updated', () => Object.assign(l, v, { rent: +v.rent, esc: +v.esc || 0, deposit: +v.deposit || 0, opening: +v.opening || 0 })) }); },
  moveOut: d => { const l = lease(d.id); openForm({ title: 'Move out ' + tName(l), submit: 'Confirm move-out', extra: `<p class="note full">Rent stops after the move-out month. ${D.settings.muniTiming === 'following' ? 'The final municipal bill is still recharged the month after. ' : ''}The deposit refund clock starts on this date.</p>`,
    fields: [{ k: 'moveOut', label: 'Move-out date', type: 'date', val: endOf(CUR), req: 1 }], onSave: v => commit(tName(l) + ' moves out ' + dL(v.moveOut), () => { l.moveOut = v.moveOut; }) }); },
  copyStmt: d => copy(statementText(lease(d.id)), 'Statement copied'),
  newBill: d => A.bill(d),
  bill: d => {
    const pid = d.id && prop(d.id) ? d.id : (D.properties[0] || {}).id; if (!pid) { toast('Add a property first'); return; }
    const m = d.m || addYM(CUR, -1); const ex = D.bills.find(b => b.propertyId === pid && b.month === m);
    if (ex) return A.editBill({ id: ex.id });
    const last = D.bills.filter(b => b.propertyId === pid).sort((a, b) => a.month < b.month ? 1 : -1)[0];
    billForm({ propertyId: pid, month: m, rates: last ? last.rates : '' });
  },
  editBill: d => billForm(byId(D.bills, d.id)),
  newProperty: () => propForm({}),
  editProperty: d => propForm(prop(d.id)),
  addUnit: d => { const us = unitsOf(d.id); openForm({ title: 'Add a unit', fields: [{ k: 'label', label: 'Unit name', val: 'Unit ' + (us.length + 1), req: 1 }, { k: 'beds', label: 'Bedrooms', type: 'number', step: 1 }, { k: 'share', label: 'Share of municipal bill %', type: 'number', val: us.length ? 0 : 100, hint: 'Adjust the other units so shares total 100%' }],
    onSave: v => commit('Unit added', () => D.units.push({ id: uid('u'), propertyId: d.id, label: v.label, beds: v.beds, share: +v.share || 0 })) }); },
  editUnit: d => { const u = unit(d.id); openForm({ title: 'Edit ' + unitName(u), fields: [{ k: 'label', label: 'Unit name', val: u.label, req: 1 }, { k: 'beds', label: 'Bedrooms', type: 'number', val: u.beds, step: 1 }, { k: 'share', label: 'Share of municipal bill %', type: 'number', val: u.share }],
    onSave: v => commit('Unit updated', () => Object.assign(u, v, { share: +v.share || 0 })) }); },
  newTicket: () => ticketForm({}),
  editTicket: d => ticketForm(byId(D.tickets, d.id)),
  tkMove: d => { const t = byId(D.tickets, d.id); commit('Job moved', () => { if (t.status === 'Open') t.status = 'In progress'; else { t.status = 'Done'; t.closed = TODAY; } }); },
  tkBack: d => { const t = byId(D.tickets, d.id); commit('Job reopened', () => { t.status = 'In progress'; t.closed = null; }); },
  tkCharge: d => { const t = byId(D.tickets, d.id); const l = leaseOfUnit(t.unitId); commit('Charged ' + money(t.cost) + ' to ' + tName(l), () => { D.adjustments.push({ id: uid('a'), leaseId: l.id, date: TODAY, desc: 'Repair recovery · ' + t.title, amount: +t.cost }); t.charged = true; }); },
  depEv: d => { const l = lease(d.id), di = depInfo(l); openForm({ title: 'Deposit · ' + tName(l), submit: 'Record', extra: `<p class="note full">Held now: <b>${money(di.held)}</b> including ${money(di.interest)} interest.</p>`, fields: [
    { k: 'type', label: 'What happened', type: 'select', opts: [['deduction', 'Deduction for damage or cleaning'], ['applied', 'Apply to unpaid rent or bills'], ['refund', 'Refund paid to tenant'], ['topup', 'Top-up received']], full: true },
    { k: 'date', label: 'Date', type: 'date', val: TODAY, req: 1 }, { k: 'amount', label: 'Amount', type: 'number', req: 1, val: Math.max(0, Math.min(di.held, balance(l))) || '' }, { k: 'note', label: 'Note', full: true, hint: 'Keep invoices or quotes for deductions; the tenant may ask for them' }],
    onSave: v => { if (!(v.amount > 0)) return 'Enter an amount above zero.'; if (v.type !== 'topup' && v.amount > di.held + 0.01) return 'That is more than the ' + money(di.held) + ' held.'; commit(depLabel(v.type) + ' recorded', () => D.depEvents.push({ id: uid('d'), leaseId: l.id, ...v })); } }); },
  depSettle: d => { const l = lease(d.id), di = depInfo(l), owe = Math.max(0, balance(l)); const app = r2(Math.min(owe, di.held)); const ref = r2(di.held - app);
    openForm({ title: 'Settle deposit · ' + tName(l), submit: 'Settle', extra: `<div class="full"><table><tbody><tr><td>Held, incl. interest</td><td class="n">${money(di.held)}</td></tr><tr><td>Apply to balance owing</td><td class="n">${money(-app)}</td></tr><tr><td><b>Refund to tenant</b></td><td class="n"><b>${money(ref)}</b></td></tr></tbody></table></div>`,
      fields: [{ k: 'date', label: 'Date', type: 'date', val: TODAY, req: 1 }, { k: 'note', label: 'Refund reference' }],
      onSave: v => commit('Deposit settled', () => { if (app > 0) D.depEvents.push({ id: uid('d'), leaseId: l.id, type: 'applied', date: v.date, amount: app, note: 'Final account' }); const di2 = depInfo(l); if (di2.held > 0.009) D.depEvents.push({ id: uid('d'), leaseId: l.id, type: 'refund', date: v.date, amount: di2.held, note: v.note }); }) }); },
  matchBank,
  postBank: () => { const ps = ui.pending || []; commit(ps.length + ' payments posted', () => ps.forEach(o => D.payments.push({ id: uid('p'), leaseId: o.l.id, date: o.date, amount: o.amt, method: 'EFT', ref: o.ref.slice(0, 40) }))); ui.bank = ''; ui.bankres = ''; ui.pending = null; render(); },
  csvLedger: () => {
    if (ui.ltab === 'schedule') { const rows = D.leases.map(l => monthRow(l, ui.ym)).filter(r => r.open || r.rent || r.muni || r.adj || r.pay || r.close); csv(['Tenant', 'Unit', 'Opening', 'Rent', 'Municipal less rates', 'Other', 'Received', 'Closing'], rows.map(r => [tName(r.l), unitName(unit(r.l.unitId), 1), r.open, r.rent, r.muni, r.adj, r.pay, r.close]), 'ledger-' + ui.ym); }
    else { const J = journal(ui.ym); csv(['Date', 'Account', 'Narration', 'Debit', 'Credit'], J.lines.map(x => [x.date, x.acc, x.desc, x.dr || '', x.cr || '']), 'journal-' + ui.ym); }
  },
  csvReport: () => { const R = reportData(ui.rep); csv(R.head, R.rows.concat(R.foot ? [R.foot] : []), ui.rep + '-' + TODAY); },
  backup: () => copy(JSON.stringify(D), 'Backup copied. Paste it somewhere safe.'),
  restore: () => openForm({ title: 'Restore from backup', submit: 'Restore', fields: [{ k: 'json', label: 'Paste your backup', type: 'textarea', full: true, req: 1 }],
    onSave: v => { try { const d = JSON.parse(v.json); if (d.v !== 1 || !Array.isArray(d.leases)) return 'That is not a Tenancy Manager backup.'; commit('Backup restored', () => { D = d; }); } catch (e) { return 'That text is not valid JSON.'; } } }),
  resetDemo: () => commit('Sample portfolio reloaded', () => { D = seed(); }),
  wipe: () => commit('Books cleared', () => { D = blank(); }),
};

function billForm(b) {
  const isNew = !b.id;
  openForm({ title: (isNew ? 'Capture' : 'Edit') + ' municipal bill', submit: isNew ? 'Capture bill' : 'Save', fields: [
    { k: 'propertyId', label: 'Property', type: 'select', opts: D.properties.map(p => [p.id, p.name]), val: b.propertyId, full: true },
    { k: 'month', label: 'Bill for month', type: 'month', val: b.month, req: 1 }, { k: 'ref', label: 'Bill or invoice number', val: b.ref },
    { k: 'rates', label: 'Property rates (owner pays)', type: 'number', val: b.rates }, { k: 'water', label: 'Water', type: 'number', val: b.water }, { k: 'elec', label: 'Electricity', type: 'number', val: b.elec },
    { k: 'refuse', label: 'Refuse removal', type: 'number', val: b.refuse }, { k: 'sewer', label: 'Sewerage / sanitation', type: 'number', val: b.sewer }, { k: 'other', label: 'Other services', type: 'number', val: b.other }],
    extra: `<p class="note full">Everything except rates is recharged to the tenants of this property by unit share.</p>`,
    onSave: v => {
      const dup = D.bills.find(x => x.propertyId === v.propertyId && x.month === v.month && x.id !== b.id); if (dup) return 'A bill for that month is already captured for this property.';
      ['rates', 'water', 'elec', 'refuse', 'sewer', 'other'].forEach(k => v[k] = +v[k] || 0);
      commit('Bill saved · ' + money(recov(v)) + ' to recharge', () => { if (isNew) D.bills.push({ id: uid('b'), ...v }); else Object.assign(byId(D.bills, b.id), v); });
    } });
}
function propForm(p) {
  const isNew = !p.id;
  openForm({ title: isNew ? 'Add a property' : 'Edit ' + p.name, fields: [
    { k: 'name', label: 'Property name', val: p.name, req: 1, full: true }, { k: 'address', label: 'Street address', val: p.address, full: true }, { k: 'city', label: 'Suburb or city', val: p.city },
    { k: 'type', label: 'Type', type: 'select', opts: ['House', 'Apartment', 'Townhouse', 'Duplex', 'Block of flats', 'Cottage', 'Commercial'].map(x => [x, x]), val: p.type || 'House' },
    { k: 'acc', label: 'Municipal account number', val: p.acc }, { k: 'erf', label: 'Erf / stand number', val: p.erf }, { k: 'owner', label: 'Owner or entity', val: p.owner, full: true }].concat(isNew ? [{ k: 'units', label: 'Number of units', type: 'number', val: 1, step: 1 }] : []),
    onSave: v => commit(isNew ? 'Property added' : 'Property updated', () => {
      if (!isNew) { Object.assign(p, v); return; }
      const id = uid('pr'); const n = Math.max(1, Math.min(50, Math.round(+v.units || 1))); delete v.units;
      D.properties.push({ id, ...v }); for (let i = 1; i <= n; i++) D.units.push({ id: uid('u'), propertyId: id, label: n > 1 ? 'Unit ' + i : 'Main', share: r2(100 / n) });
    }) });
}
function ticketForm(t) {
  const isNew = !t.id;
  openForm({ title: isNew ? 'Log maintenance' : 'Edit job', fields: [
    { k: 'title', label: 'What needs doing', val: t.title, req: 1, full: true }, { k: 'unitId', label: 'Where', type: 'select', opts: unitOpts(false), val: t.unitId, full: true },
    { k: 'pri', label: 'Priority', type: 'select', opts: ['Urgent', 'High', 'Normal', 'Low'].map(x => [x, x]), val: t.pri || 'Normal' }, { k: 'status', label: 'Status', type: 'select', opts: ['Open', 'In progress', 'Done'].map(x => [x, x]), val: t.status || 'Open' },
    { k: 'vendor', label: 'Contractor', val: t.vendor }, { k: 'cost', label: 'Quote or cost', type: 'number', val: t.cost }, { k: 'opened', label: 'Reported on', type: 'date', val: t.opened || TODAY }],
    onSave: v => commit(isNew ? 'Job logged' : 'Job updated', () => { v.cost = +v.cost || 0; if (isNew) D.tickets.push({ id: uid('k'), ...v }); else Object.assign(t, v); if (v.status === 'Done' && !t.closed) (isNew ? D.tickets[D.tickets.length - 1] : t).closed = TODAY; }) });
}

/* ---------- render ---------- */
const VIEWS = { dashboard: ['Dashboard', vDash], properties: ['Properties', vProps], tenants: ['Tenants & leases', vTenants], ledger: ['General ledger', vLedger], municipal: ['Municipal bills', vMuni],
  payments: ['Payments', vPay], deposits: ['Deposit tracker', vDeps], maintenance: ['Maintenance', vMaint], reports: ['Reports', vReports], setup: ['Setup', vSetup] };
function render() {
  const nt = todayStr(); if (nt !== TODAY) { TODAY = nt; CUR = nt.slice(0, 7); }
  EC.clear(); post.length = 0;
  const [title, fn] = VIEWS[route];
  $('#ptitle').textContent = title; document.title = title + ' · Tenancy Manager';
  $('#coname').textContent = D.settings.company;
  let html; try { html = fn(); } catch (e) { console.error(e); html = `<div class="empty">This view could not be drawn: ${esc(e.message)}</div>`; }
  $('#view').innerHTML = html;
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === route));
  const open = D.tickets.filter(t => t.status !== 'Done').length; $('#cntM').textContent = open || ''; $('#cntM').hidden = !open;
  post.forEach(f => f());
  const tq = $('#tq'); if (tq) tq.oninput = () => { ui.tq = tq.value; const pos = tq.selectionStart; render(); const n = $('#tq'); n.focus(); n.setSelectionRange(pos, pos); };
  const sf = $('#setf'); if (sf) sf.onsubmit = e => { e.preventDefault(); const g = k => $('#s_' + k).value.trim();
    commit('Settings saved', () => Object.assign(D.settings, { company: g('company') || 'My Property Portfolio', cur: g('cur') || 'R', ledgerStart: g('ledgerStart') || D.settings.ledgerStart, muniTiming: g('muniTiming'), depRate: +g('depRate') || 0, refundDays: +g('refundDays') || 14, prorate: $('#s_prorate').checked })); };
  renderDrawer();
}
function renderDrawer() {
  const l = ui.drawer && lease(ui.drawer);
  if (!l) { $('#dov').hidden = true; document.body.classList.remove('dopen'); return; }
  EC.clear(); $('#drawer').innerHTML = drawerHTML(l); $('#dov').hidden = false; document.body.classList.add('dopen');
}
function route_() { const h = location.hash.slice(1); route = VIEWS[h] ? h : 'dashboard'; ui.drawer = null; render(); window.scrollTo(0, 0); }

document.addEventListener('click', e => {
  const nb = e.target.closest('#newbtn'); const menu = $('#newmenu');
  if (nb) { menu.hidden = !menu.hidden; nb.setAttribute('aria-expanded', String(!menu.hidden)); return; }
  if (!e.target.closest('#newmenu')) menu.hidden = true;
  if (!e.target.closest('.srch')) $('#qres').hidden = true;
  if (e.target.id === 'dov') { A.closeDrawer(); return; }
  if (e.target.id === 'mov') { closeModal(); return; }
  const t = e.target.closest('[data-act]'); if (!t || t.tagName === 'SELECT') return;
  const f = A[t.dataset.act]; if (!f) return;
  if (t.tagName === 'A') e.preventDefault();
  menu.hidden = true; $('#qres').hidden = true;
  f(t.dataset);
});
document.addEventListener('change', e => { const t = e.target; if (t.dataset && t.dataset.act === 'mset') { ui[t.dataset.k] = t.value; render(); } });
document.addEventListener('submit', e => { if (e.target.id === 'mf') { e.preventDefault(); const err = formSave && formSave(); if (typeof err === 'string') { const p = $('#ferr'); p.textContent = err; p.hidden = false; } else closeModal(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#mov').hidden) closeModal(); else if (ui.drawer) A.closeDrawer(); } });
window.addEventListener('hashchange', route_);
$('#q').addEventListener('input', () => {
  const q = $('#q').value.trim().toLowerCase(), r = $('#qres'); if (!q) { r.hidden = true; return; }
  const hits = [];
  D.leases.forEach(l => { const t = ten(l.tenantId) || {}; if ([t.name, t.phone, t.email, l.ref].join(' ').toLowerCase().includes(q)) hits.push(`<button data-act="open" data-id="${l.id}">${esc(t.name)}<small>${esc(unitName(unit(l.unitId)))} · ${esc(l.ref)} · ${money(balance(l))}</small></button>`); });
  D.properties.forEach(p => { if ([p.name, p.address, p.city, p.acc].join(' ').toLowerCase().includes(q)) hits.push(`<button data-act="go" data-id="properties">${esc(p.name)}<small>Property · ${esc(p.address)}</small></button>`); });
  r.innerHTML = hits.slice(0, 8).join('') || '<p class="note" style="padding:8px 10px">No matches</p>'; r.hidden = false;
});

/* ---------- sample portfolio ---------- */
function seed() {
  let s = 20261209; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  const M = o => addYM(CUR, o);
  const d = blank(); d.settings.company = 'Red Door Properties'; d.settings.ledgerStart = M(-6);
  const P = [
    ['Oakwood Mews', '14 Oak Avenue, Parktown North', 'Johannesburg', 'Townhouse', '2041', '5500 2873 1104', [['Unit 1', 40, 3], ['Unit 2', 30, 2], ['Unit 3', 30, 2]], [1850, 2100, 3900, 620, 540]],
    ['Sea Point 5B', '22 Beach Road, Sea Point', 'Cape Town', 'Apartment', '1187', '3012 7746 02', [['Main', 100, 2]], [1290, 620, 1200, 310, 290]],
    ['Glenwood House', '8 Cedar Road, Glenwood', 'Durban', 'House', '873', '410 552 9981', [['Main', 100, 4]], [1420, 980, 1650, 380, 410]],
    ['Brooklyn Duplex', '31 Bourke Street, Brooklyn', 'Pretoria', 'Duplex', '455', '7781 0034 551', [['Unit A', 50, 3], ['Unit B', 50, 3]], [1350, 1500, 2600, 450, 420]],
    ['Linden Cottage', '5 Fourth Avenue, Linden', 'Johannesburg', 'Cottage', '3310', '5500 4412 0937', [['Main', 100, 2]], [980, 760, 1450, 350, 320]],
    ['Rondebosch Flat 2', '11 Main Road, Rondebosch', 'Cape Town', 'Apartment', '2290', '3015 2201 77', [['Main', 100, 1]], [1100, 540, 0, 290, 260]],
  ];
  P.forEach(([name, address, city, type, erf, acc, us, base], i) => {
    const id = 'pr' + (i + 1); d.properties.push({ id, name, address, city, type, erf, acc, owner: i < 3 ? 'Red Door Properties (Pty) Ltd' : 'Family Trust' });
    us.forEach(([label, share, beds], j) => d.units.push({ id: 'u' + (i + 1) + (j + 1), propertyId: id, label, share, beds }));
    for (let o = -7; o <= -1; o++) {
      const m = M(o); if (i === 5 && o === -1) continue;
      const mo = +m.slice(5), winter = mo >= 6 && mo <= 8 ? 1.25 : 1, j = () => 0.86 + rnd() * 0.28;
      d.bills.push({ id: 'b' + id + m, propertyId: id, month: m, ref: 'INV' + (880000 + Math.floor(rnd() * 99999)),
        rates: r2(base[0] * (mo >= 7 || m.slice(0, 4) > '2026' ? 1.06 : 1)), water: r2(base[1] * j()), elec: r2(base[2] * winter * j()), refuse: base[3], sewer: base[4], other: 0 });
    }
  });
  const T = [
    ['Thandi Nkosi', '082 555 0141', 'thandi.nkosi@example.com', 'Bank analyst', 'u11', M(-21) + '-01', endOf(M(2)), 9500, 8, 19000, M(-22) + '-20', 'good'],
    ['Pieter van Wyk', '083 555 0192', 'pieter.vw@example.com', 'Electrician', 'u12', M(-4) + '-15', M(8) + '-14', 7800, 8, 7800, M(-4) + '-10', 'late'],
    ['Aisha Patel', '084 555 0117', 'aisha.patel@example.com', 'Pharmacist', 'u13', M(-35) + '-01', endOf(CUR), 7200, 10, 7200, M(-36) + '-24', 'good'],
    ['Sipho Dlamini', '072 555 0163', 'sipho.d@example.com', 'Teacher', 'u31', M(-17) + '-01', endOf(M(6)), 11500, 7, 23000, M(-18) + '-25', 'partial'],
    ['Megan Fourie', '076 555 0108', 'megan.fourie@example.com', 'Designer', 'u21', M(-25) + '-01', endOf(M(-2)), 14800, 8, 29600, M(-26) + '-20', 'good'],
    ['Lerato Mokoena', '079 555 0175', 'lerato.m@example.com', 'Nurse', 'u41', M(-19) + '-01', endOf(M(4)), 6900, 8, 6900, M(-20) + '-26', 'late'],
    ['Johan Botha', '082 555 0129', 'johan.botha@example.com', 'Self-employed', 'u51', M(-22) + '-01', endOf(M(1)), 8800, 9, 17600, M(-23) + '-22', 'arrears'],
    ['Nadia Adams', '071 555 0186', 'nadia.adams@example.com', 'Attorney', 'u61', M(-11) + '-01', endOf(M(12)), 12400, 8, 12400, M(-12) + '-18', 'good'],
    ['Kabelo Molefe', '073 555 0150', 'kabelo.m@example.com', 'Engineer', 'u42', M(-33) + '-01', endOf(M(-10)), 6500, 8, 9000, M(-34) + '-20', 'good'],
  ];
  T.forEach(([name, phone, email, employer, unitId, start, end, rent, esc_, deposit, depDate, pat], i) => {
    const tid = 't' + (i + 1), lid = 'l' + (i + 1); const u = d.units.find(x => x.id === unitId), p = d.properties.find(x => x.id === u.propertyId);
    d.tenants.push({ id: tid, name, phone, email, employer, idno: '', emergency: '', notes: '' });
    d.leases.push({ id: lid, tenantId: tid, unitId, start, end, rent, esc: esc_, deposit, depDate, opening: 0, notice: 1, pat,
      ref: (p.name.replace(/[^A-Za-z]/g, '').slice(0, 3) + (u.label.match(/\d|[A-Z]$/) ? u.label.slice(-1) : '') + '-' + name.split(' ').pop()).toUpperCase().replace(/\s/g, '') });
  });
  d.leases[8].moveOut = endOf(M(-1));
  d.leases[3].opening = 0;
  const prevD = D; D = d; EC.clear();
  d.leases.forEach(l => {
    months(d.settings.ledgerStart, CUR).forEach(ym => {
      EC.clear(); const due = r2(sum(entries(l).filter(e => e.ym === ym && e.type !== 'pay'), e => e.amt)); if (!due) return;
      let day = 1 + Math.floor(rnd() * 3), amt = due;
      if (l.pat === 'late') day = 5 + Math.floor(rnd() * 8);
      if (l.pat === 'partial' && ym >= M(-4)) { amt = Math.round(due * 0.85 / 100) * 100; day = 2 + Math.floor(rnd() * 4); }
      if (l.pat === 'arrears') { if (ym === M(-2) || ym === CUR) return; if (ym === M(-1)) { amt = r2(due / 2); day = 18; } }
      if (l.moveOut && ym > ymOf(l.moveOut)) return;
      const date = ym + '-' + pad(Math.min(day, daysIn(ym)));
      if (date > TODAY) return;
      d.payments.push({ id: 'p' + l.id + ym, leaseId: l.id, date, amount: amt, method: l.pat === 'good' && +l.id.slice(1) % 2 ? 'Debit order' : 'EFT', ref: l.ref });
    });
    delete l.pat;
  });
  const tk = (title, unitId, pri, status, vendor, cost, o) => d.tickets.push({ id: 'k' + (d.tickets.length + 1), title, unitId, pri, status, vendor, cost, opened: addDays(TODAY, -o), closed: status === 'Done' ? addDays(TODAY, -o + 2) : null });
  tk('Geyser leaking through ceiling', 'u31', 'Urgent', 'In progress', 'Coastal Plumbing', 3850, 3);
  tk('Gate motor not closing', 'u11', 'High', 'Open', '', 0, 1);
  tk('Repaint and clean after move-out', 'u42', 'Normal', 'Open', 'Brightwall Painters', 6200, 6);
  tk('Damp patch in main bedroom', 'u21', 'Normal', 'Open', '', 0, 12);
  tk('Replace kitchen mixer tap', 'u51', 'Low', 'Done', 'Linden Handyman', 640, 20);
  EC.clear(); D = prevD;
  return d;
}

/* ---------- boot ---------- */
D = load() || seed(); save();
route_();
})();
