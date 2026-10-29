'use strict';
/* Calculate Hub: Single value, Bulk file, Compare, Payer, Budget and Compress modes.
   Loaded before the main script; the main script calls Hub.render(modeId). */
window.Hub = (() => {
  const q = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
  const load = (k, f) => { try { const v = localStorage.getItem(k); return v === null ? f : JSON.parse(v); } catch { return f; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  class HubError extends Error {}
  const need = (ok, msg) => { if (!ok) throw new HubError(msg); };

  /* ---------- numbers and dates ---------- */
  const num = s => {
    const t = String(s ?? '').replace(/[,\s ]/g, '').replace(/^(AED|USD)/i, '');
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : NaN;
  };
  const fix = (v, d = 2) => (Object.is(v, -0) ? 0 : v).toLocaleString('en-US', {minimumFractionDigits:d, maximumFractionDigits:d});
  const grp = (v, max = 2) => (Object.is(v, -0) ? 0 : v).toLocaleString('en-US', {maximumFractionDigits:max});
  const aed = v => `AED ${fix(v)}`;
  const pct = v => `${grp(v, 1)}%`;
  const signed = (v, f) => (v > 0 ? '+' : '') + f(v);
  const DAY = 864e5;
  const pad = n => String(n).padStart(2, '0');
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const toUTC = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : NaN; };
  const today = () => toUTC(todayISO());
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const fmtDate = t => new Date(t).toLocaleDateString('en-GB', {timeZone:'UTC', day:'numeric', month:'short', year:'numeric'});
  const isWorkday = t => { const d = new Date(t).getUTCDay(); return d !== 0 && d !== 6; };
  function workdaysBetween(a, b){
    let sign = 1;
    if (b < a){ [a, b] = [b, a]; sign = -1; }
    const days = Math.round((b - a) / DAY), weeks = Math.floor(days / 7);
    let n = weeks * 5, t = a + weeks * 7 * DAY;
    for (let i = 0; i < days % 7; i++, t += DAY) if (isWorkday(t)) n++;
    return n * sign;
  }
  function addWorkdays(t, n){
    const step = n < 0 ? -DAY : DAY;
    for (let left = Math.abs(n); left > 0;){ t += step; if (isWorkday(t)) left--; }
    return t;
  }
  function noticeStatus(end, noticeDays){
    const t = today(), deadline = end - noticeDays * DAY, left = Math.round((deadline - t) / DAY);
    if (t > end) return {label:`Expired ${Math.round((t - end) / DAY)}d ago`, kind:'danger', deadline, left};
    if (left < 0) return {label:'Notice date passed', kind:'danger', deadline, left};
    if (left <= 45) return {label:`Act in ${left}d`, kind:'amber', deadline, left};
    return {label:'Active', kind:'success', deadline, left};
  }
  const fmtSize = b => b < 1024 ? `${b} B` : b < 1048576 ? `${grp(b / 1024, 1)} KB` : `${grp(b / 1048576, 1)} MB`;

  /* ---------- shared markup ---------- */
  const pill = (label, kind) => `<span class="pill ${kind}">${esc(label)}</span>`;
  function resultMarkup(r, copy = true){
    return `<div class="h-rl">${esc(r.caption)}</div><div class="h-rv">${esc(r.value)}</div>`
      + (r.status ? `<div class="h-rs">${pill(r.status.label, r.status.kind)}</div>` : '')
      + `<div class="h-rf">${esc(r.formula)}</div>`
      + (r.grid && r.grid.length ? `<div class="h-rg">${r.grid.map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : '')
      + (copy ? '<button class="h-rbtn" data-copy>Copy result</button>' : '');
  }
  // spec: {id, label, type:'num'|'text'|'date'|'select', unit, value, options:[[value,text]], min, int, required}
  function field(s){
    let input;
    if (s.type === 'select')
      input = `<select class="h-input" id="${s.id}">${s.options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(s.value) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    else if (s.type === 'date') input = `<input class="h-input" type="date" id="${s.id}" value="${esc(s.value)}">`;
    else if (s.type === 'text') input = `<input class="h-input" type="text" id="${s.id}" value="${esc(s.value)}" autocomplete="off">`;
    else input = `<input class="h-input" id="${s.id}" value="${esc(s.value)}" inputmode="decimal" autocomplete="off" spellcheck="false">`;
    return `<div class="h-field" data-field="${s.id}"><label class="h-label" for="${s.id}">${esc(s.label)}</label>`
      + `<div class="h-in">${input}${s.unit ? `<span class="h-unit">${esc(s.unit)}</span>` : ''}</div><div class="h-err" hidden></div></div>`;
  }
  // Reads and validates one field; shows the error under it. Returns {ok, value}.
  function readField(s){
    const box = document.querySelector(`[data-field="${s.id}"]`), raw = q('#' + CSS.escape(s.id)).value;
    let v = raw, err = '';
    if (s.type === 'date'){ v = toUTC(raw); if (Number.isNaN(v)) err = 'Error: choose a date'; }
    else if (s.type === 'text'){ v = raw.trim(); if (s.required && !v) err = `Error: enter a ${s.label.toLowerCase()}`; }
    else if (s.type !== 'select'){
      v = num(raw);
      if (Number.isNaN(v)) err = 'Error: enter a number';
      else if (s.int && !Number.isInteger(v)) err = 'Error: enter a whole number';
      else if (s.min !== undefined && v < s.min) err = `Error: enter ${grp(s.min)} or more`;
      else if (s.max !== undefined && v > s.max) err = `Error: enter ${grp(s.max)} or less`;
    }
    box.classList.toggle('h-bad', !!err);
    const e = box.querySelector('.h-err'); e.hidden = !err; e.textContent = err;
    return {ok:!err, value:v};
  }
  function readForm(specs){
    const out = {}; let ok = true;
    for (const s of specs){ const r = readField(s); out[s.key ?? s.id] = r.value; ok = ok && r.ok; }
    return ok ? out : null;
  }
  function dropZone(key, {multiple = false, sample = false} = {}){
    return `<div class="h-drop" data-drop="${key}"><input type="file" data-file="${key}" hidden ${multiple ? 'multiple' : 'accept=".csv,.txt,text/csv"'}>`
      + `<b>Drop ${multiple ? 'files' : 'a CSV file'} here</b>`
      + `<div class="h-row" style="justify-content:center"><button class="h-btn s" data-pick="${key}">Choose ${multiple ? 'files' : 'file'}</button>`
      + (sample ? `<button class="h-btn g" data-sample="${key}">Load sample</button>` : '') + '</div></div>';
  }
  // cols: [label, numeric?]; rows: cells {v, n, pill:[label,kind], cls}; rowCls per row optional
  function table(cols, rows, rowCls = []){
    return `<div class="h-tw"><table><thead><tr>${cols.map(([t, n]) => `<th${n ? ' class="n"' : ''}>${esc(t)}</th>`).join('')}</tr></thead><tbody>`
      + rows.map((r, i) => `<tr${rowCls[i] ? ` class="${rowCls[i]}"` : ''}>${r.map(c => {
          if (c.html) return `<td${c.n ? ' class="n"' : ''}>${c.html}</td>`;
          if (c.pill) return `<td>${pill(c.pill[0], c.pill[1])}</td>`;
          const cls = [c.n ? 'n' : '', c.cls || ''].join(' ').trim();
          return `<td${cls ? ` class="${cls}"` : ''}>${esc(c.v)}${c.note ? `<small>${esc(c.note)}</small>` : ''}</td>`;
        }).join('')}</tr>`).join('')
      + '</tbody></table></div>';
  }
  function download(name, blob){
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const csvCell = c => { c = String(c ?? ''); return /[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c; };
  const toCSV = (header, rows) => '﻿' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  const csvBlob = (header, rows) => new Blob([toCSV(header, rows)], {type:'text/csv'});
  function banner(msg, kind = 'danger'){
    const root = q('#hub-root');
    root.querySelector('.h-banner')?.remove();
    if (!msg) return;
    root.firstElementChild.insertAdjacentHTML('afterbegin', `<p class="h-banner ${kind}" role="alert">${esc(msg)}</p>`);
  }

  /* ---------- CSV ---------- */
  function parseCSV(text){
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const count = ch => first.split(ch).length - 1;
    const delim = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
    const rows = []; let row = [], f = '', quoted = false;
    for (let i = 0; i < text.length; i++){
      const c = text[i];
      if (quoted){
        if (c === '"'){ if (text[i + 1] === '"'){ f += '"'; i++; } else quoted = false; }
        else f += c;
        continue;
      }
      if (c === '"' && f === ''){ quoted = true; continue; }
      if (c === delim){ row.push(f); f = ''; continue; }
      if (c === '\n' || c === '\r'){
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
        continue;
      }
      f += c;
    }
    if (f !== '' || row.length){ row.push(f); rows.push(row); }
    const kept = rows.filter(r => r.some(c => c.trim() !== ''));
    if (kept.length < 2) throw new HubError('The file needs a header row and at least one data row.');
    const header = kept[0].map((h, i) => h.trim() || `Column ${i + 1}`);
    // Semicolon files usually come from locales that write 1.200,50 for 1200.50.
    const cell = delim === ';' ? x => /^-?[\d.]*\d,\d+$/.test(x) ? x.replace(/\./g, '').replace(',', '.') : x : x => x;
    return {header, rows:kept.slice(1).map(r => {
      const a = r.slice(0, header.length).map(x => cell(x.trim()));
      while (a.length < header.length) a.push('');
      return a;
    })};
  }
  const numericCols = t => t.header.map((_, i) => i).filter(i => {
    const vals = t.rows.map(r => r[i]).filter(v => v !== '');
    return vals.length && vals.filter(v => !Number.isNaN(num(v))).length >= vals.length / 2;
  });
  const pickCol = (t, re, cands) => cands.find(i => re.test(t.header[i])) ?? cands.at(-1) ?? 0;
  async function readCSVFile(file){
    if (file.size > 20 * 1048576) throw new HubError('That file is larger than 20 MB. Split it into smaller files.');
    try { return parseCSV(await file.text()); }
    catch (e){ throw e instanceof HubError ? e : new HubError('Could not read that file. Use a CSV file.'); }
  }
  const sampleTable = (header, rows) => ({header, rows:rows.map(r => r.map(String))});
  const SAMPLE_PRICES = sampleTable(['Code','Service','Price'], [
    ['99203','Consultation, level 3','350.00'], ['99213','Follow-up visit, level 3','220.00'], ['71046','Chest X-ray, two views','240.00'],
    ['80053','Metabolic panel','95.00'], ['93000','ECG, 12 lead','180.00'], ['85025','Complete blood count','60.00'],
    ['70450','CT head without contrast','1450.00'], ['76700','Ultrasound, abdomen','620.00'], ['97110','Physiotherapy, 15 minutes','150.00'],
    ['J1885','Ketorolac injection','45.00']]);
  const SAMPLE_PROPOSED = sampleTable(['Code','Service','Price'], [
    ['99203','Consultation, level 3','367.50'], ['99213','Follow-up visit, level 3','231.00'], ['71046','Chest X-ray, two views','228.00'],
    ['80053','Metabolic panel','95.00'], ['85025','Complete blood count','63.00'], ['70450','CT head without contrast','1595.00'],
    ['76700','Ultrasound, abdomen','598.00'], ['97110','Physiotherapy, 15 minutes','150.00'], ['J1885','Ketorolac injection','47.25'],
    ['99284','Emergency visit, level 4','780.00']]);

  /* =========================================================
     Single value
     ========================================================= */
  const N = (id, label, unit, def, extra = {}) => ({id, label, unit, def:String(def), type:'num', ...extra});
  const Dt = (id, label, def) => ({id, label, type:'date', def});
  const Sel = (id, label, options, def) => ({id, label, type:'select', options, def:def ?? options[0]});
  const CATS = [['fav','Favourites'],['percent','Percent'],['money','Money'],['dates','Dates'],['rcm','RCM'],['plan','Plan'],['tools','Tools']];
  const band = (v, good, watch, words = ['On target','Watch','High']) =>
    v <= good ? {label:words[0], kind:'success'} : v <= watch ? {label:words[1], kind:'amber'} : {label:words[2], kind:'danger'};

  const CALCS = [
    {id:'pct-of', cat:'percent', name:'Percent of a value', desc:'Find a share of an amount, such as co-insurance on a claim.',
     fields:[N('p','Percent','%',20), N('v','Value','AED',1250)],
     run:({p, v}) => { const r = v * p / 100; return {caption:'Share', value:aed(r), formula:`${fix(v)} × ${grp(p, 4)}% = ${fix(r)}`, grid:[['Value', fix(v)], ['Rest', fix(v - r)]]}; }},
    {id:'pct-change', cat:'percent', name:'Percent change', desc:'Change between an old and a new figure, such as last year’s and this year’s tariff.',
     fields:[N('a','Old value','AED',350), N('b','New value','AED',367.5)],
     run:({a, b}) => {
       need(a !== 0, 'The old value cannot be 0.');
       const c = (b - a) / Math.abs(a) * 100;
       return {caption:'Change', value:signed(c, pct), formula:`(${fix(b)} − ${fix(a)}) ÷ ${fix(Math.abs(a))} × 100 = ${grp(c, 4)}%`,
               grid:[['Difference', signed(b - a, fix)]],
               status:c > 0 ? {label:'Increase', kind:'teal'} : c < 0 ? {label:'Decrease', kind:'success'} : {label:'Unchanged', kind:'neutral'}};
     }},
    {id:'pct-is', cat:'percent', name:'What percent is it', desc:'Express one amount as a share of another, such as denied value out of billed value.',
     fields:[N('part','Part','AED',180), N('whole','Whole','AED',1200)],
     run:({part, whole}) => { need(whole !== 0, 'The whole cannot be 0.'); const r = part / whole * 100;
       return {caption:'Share of whole', value:pct(r), formula:`${fix(part)} ÷ ${fix(whole)} × 100 = ${grp(r, 4)}%`}; }},
    {id:'pct-adjust', cat:'percent', name:'Add or remove a percent', desc:'Raise or cut an amount by a percentage.',
     fields:[N('v','Value','AED',1000), N('p','Percent','%',7.5), Sel('dir','Direction',['Add','Subtract'])],
     run:({v, p, dir}) => { const s = dir === 'Add' ? 1 : -1, r = v * (1 + s * p / 100);
       return {caption:dir === 'Add' ? 'After increase' : 'After decrease', value:aed(r), formula:`${fix(v)} × (1 ${s > 0 ? '+' : '−'} ${grp(p, 4)}%) = ${fix(r)}`, grid:[['Change', signed(r - v, fix)]]}; }},
    {id:'pct-reverse', cat:'percent', name:'Value before a change', desc:'Find the original amount when you know the result and the percentage applied.',
     fields:[N('f','Final value','AED',1050), N('p','Percent applied','%',5)],
     run:({f, p}) => { need(p !== -100, 'A change of −100% has no original value.'); const r = f / (1 + p / 100);
       return {caption:'Original value', value:aed(r), formula:`${fix(f)} ÷ (1 + ${grp(p, 4)}%) = ${fix(r)}`, grid:[['Change', signed(f - r, fix)]]}; }},

    {id:'vat', cat:'money', name:'VAT', desc:'Add VAT to a net amount or take it out of a gross amount. The UAE standard rate is 5%.',
     fields:[N('a','Amount','AED',1000), N('r','VAT rate','%',5,{min:0}), Sel('mode','Mode',['Add VAT','Remove VAT'])],
     run:({a, r, mode}) => {
       if (mode === 'Add VAT'){ const vat = a * r / 100;
         return {caption:'Gross amount', value:aed(a + vat), formula:`${fix(a)} + ${fix(a)} × ${grp(r, 4)}% = ${fix(a + vat)}`, grid:[['Net', fix(a)], ['VAT', fix(vat)]]}; }
       const net = a / (1 + r / 100);
       return {caption:'Net amount', value:aed(net), formula:`${fix(a)} ÷ (1 + ${grp(r, 4)}%) = ${fix(net)}`, grid:[['Gross', fix(a)], ['VAT', fix(a - net)]]};
     }},
    {id:'discount', cat:'money', name:'Discount', desc:'Net price after a discount off list price, such as a payer discount off the tariff.',
     fields:[N('l','List price','AED',2400), N('d','Discount','%',12,{min:0})],
     run:({l, d}) => { const net = l * (1 - d / 100);
       return {caption:'Net price', value:aed(net), formula:`${fix(l)} × (1 − ${grp(d, 4)}%) = ${fix(net)}`, grid:[['Saving', fix(l - net)]]}; }},
    {id:'margin', cat:'money', name:'Price from margin', desc:'Set a price that earns a target margin on cost.',
     fields:[N('c','Cost','AED',800,{min:0}), N('m','Target margin','%',25)],
     run:({c, m}) => { need(m < 100, 'Margin must be below 100%.'); const p = c / (1 - m / 100);
       return {caption:'Price', value:aed(p), formula:`${fix(c)} ÷ (1 − ${grp(m, 4)}%) = ${fix(p)}`, grid:[['Profit', fix(p - c)], ['Markup', c ? pct((p - c) / c * 100) : 'n/a']]}; }},
    {id:'compound', cat:'money', name:'Compound growth', desc:'Future value of an amount growing at a fixed annual rate.',
     fields:[N('P','Principal','AED',50000,{min:0}), N('r','Annual rate','%',4), N('t','Years','yrs',5,{min:0,max:100}), Sel('n','Compounding',['Yearly','Quarterly','Monthly'])],
     run:({P, r, t, n}) => { const k = {Yearly:1, Quarterly:4, Monthly:12}[n], fv = P * Math.pow(1 + r / 100 / k, k * t), eff = (Math.pow(1 + r / 100 / k, k) - 1) * 100;
       return {caption:'Future value', value:aed(fv), formula:`${fix(P)} × (1 + ${grp(r, 4)}% ÷ ${k})^(${k} × ${grp(t, 4)}) = ${fix(fv)}`, grid:[['Growth', fix(fv - P)], ['Effective rate', pct(eff)]]}; }},
    {id:'loan', cat:'money', name:'Loan instalment', desc:'Equal monthly payment on a loan or financed equipment.',
     fields:[N('P','Loan amount','AED',250000,{min:0}), N('r','Annual rate','%',6,{min:0}), N('m','Term','months',48,{min:1,max:600,int:true})],
     run:({P, r, m}) => { const i = r / 1200, pay = i ? P * i * Math.pow(1 + i, m) / (Math.pow(1 + i, m) - 1) : P / m;
       return {caption:'Monthly instalment', value:aed(pay),
               formula:i ? `${fix(P)} × i × (1 + i)^${m} ÷ ((1 + i)^${m} − 1), i = ${grp(r, 4)}% ÷ 12 → ${fix(pay)}` : `${fix(P)} ÷ ${m} = ${fix(pay)}`,
               grid:[['Total paid', fix(pay * m)], ['Interest', fix(pay * m - P)]]}; }},

    {id:'days-between', cat:'dates', name:'Days between dates', desc:'Calendar and working days between two dates. Working days are Monday to Friday.',
     fields:[Dt('a','From','today'), Dt('b','To','+30')],
     run:({a, b}) => { const d = Math.round((b - a) / DAY), w = workdaysBetween(a, b), parts = CalcEngine.dateDiff(a, b);
       return {caption:'Calendar days', value:`${grp(d, 0)} days`, formula:`${fmtDate(b)} − ${fmtDate(a)} = ${grp(d, 0)} days`,
               grid:[['Working days', grp(w, 0)], ['Weeks', `${grp(Math.trunc(d / 7), 0)} w ${Math.abs(d % 7)} d`], ['Months', grp(parts.years * 12 + parts.months, 0)]]}; }},
    {id:'add-days', cat:'dates', name:'Add days to a date', desc:'Count forward or back by calendar or working days, such as a 30-day payment term.',
     fields:[Dt('d','Start date','today'), N('n','Days','days',30,{int:true,min:-36500,max:36500}), Sel('mode','Count',['Calendar days','Working days'])],
     run:({d, n, mode}) => { const r = mode === 'Calendar days' ? d + n * DAY : addWorkdays(d, n);
       return {caption:'Result date', value:fmtDate(r), formula:`${fmtDate(d)} ${n < 0 ? '−' : '+'} ${grp(Math.abs(n), 0)} ${mode.toLowerCase()} = ${fmtDate(r)}`,
               grid:[['Weekday', new Date(r).toLocaleDateString('en-GB', {timeZone:'UTC', weekday:'long'})]]}; }},
    {id:'notice', cat:'dates', name:'Contract notice deadline', desc:'Last day to give notice before a payer contract renews or ends.',
     fields:[Dt('end','Contract end date','+120'), N('n','Notice period','days',90,{min:0,max:3650,int:true})],
     run:({end, n}) => { const s = noticeStatus(end, n);
       return {caption:'Notice deadline', value:fmtDate(s.deadline), formula:`${fmtDate(end)} − ${grp(n, 0)} days = ${fmtDate(s.deadline)}`,
               grid:[['Days left', grp(s.left, 0)], ['Ends', fmtDate(end)]], status:s}; }},
    {id:'filing', cat:'dates', name:'Claim filing deadline', desc:'Last day to submit a claim within the payer’s filing window.',
     fields:[Dt('d','Service date','-20'), N('n','Filing window','days',30,{min:0,max:3650,int:true})],
     run:({d, n}) => { const dl = d + n * DAY, left = Math.round((dl - today()) / DAY);
       return {caption:'Submit by', value:fmtDate(dl), formula:`${fmtDate(d)} + ${grp(n, 0)} days = ${fmtDate(dl)}`, grid:[['Days left', grp(left, 0)]],
               status:left < 0 ? {label:'Expired', kind:'danger'} : left <= 7 ? {label:`Act in ${left}d`, kind:'amber'} : {label:'Active', kind:'success'}}; }},

    {id:'tariff', cat:'rcm', name:'Tariff revision', desc:'Tariff uplift, escalation clauses, annual revision.',
     fields:[N('c','Current tariff','AED',12500,{min:0}), N('r','Revision','%',5.5)],
     run:({c, r}) => { const n = c * (1 + r / 100);
       return {caption:'New tariff', value:aed(n), formula:`${fix(c)} × (1 + ${grp(r, 4)}%) = ${fix(n)}`, grid:[['Old', grp(c)], ['Change', signed(n - c, fix)], ['Rate', pct(r)]]}; }},
    {id:'escalation', cat:'rcm', name:'Escalation clause', desc:'Tariff after several years of a fixed annual escalation.',
     fields:[N('b','Base tariff','AED',10000,{min:0}), N('e','Annual escalation','%',3), N('y','Years','yrs',3,{min:0,max:100,int:true})],
     run:({b, e, y}) => { const v = b * Math.pow(1 + e / 100, y);
       return {caption:`Tariff in year ${y}`, value:aed(v), formula:`${fix(b)} × (1 + ${grp(e, 4)}%)^${y} = ${fix(v)}`,
               grid:[['Total rise', signed(v - b, fix)], ['Cumulative', b ? signed((v - b) / b * 100, pct) : 'n/a']]}; }},
    {id:'drg', cat:'rcm', name:'DRG price', desc:'Inpatient case price from a base rate and the DRG relative weight.',
     fields:[N('base','Base rate','AED',8500,{min:0}), N('rw','Relative weight','×',1.42,{min:0}), N('adj','Adjustment','%',0)],
     run:({base, rw, adj}) => { const p = base * rw * (1 + adj / 100);
       return {caption:'DRG price', value:aed(p), formula:`${fix(base)} × ${grp(rw, 4)} × (1 + ${grp(adj, 4)}%) = ${fix(p)}`, grid:[['Before adjustment', fix(base * rw)]]}; }},
    {id:'per-diem', cat:'rcm', name:'Per diem stay', desc:'Stay price at a daily rate, with a reduced rate for days past the outlier threshold.',
     fields:[N('rate','Daily rate','AED',1800,{min:0}), N('los','Length of stay','days',9,{min:0,int:true}), N('thr','Outlier threshold','days',7,{min:0,int:true}), N('or','Outlier rate','%',60,{min:0})],
     run:({rate, los, thr, or}) => { const inD = Math.min(los, thr), outD = Math.max(0, los - thr), t = rate * inD + rate * or / 100 * outD;
       return {caption:'Stay total', value:aed(t), formula:`${fix(rate)} × ${inD} + ${fix(rate)} × ${grp(or, 4)}% × ${outD} = ${fix(t)}`,
               grid:[['Standard days', String(inD)], ['Outlier days', String(outD)], ['Per day', los ? fix(t / los) : 'n/a']]}; }},
    {id:'patient-share', cat:'rcm', name:'Patient share', desc:'Split a claim between patient and payer after deductible, co-insurance and cap. Set the cap to 0 for no cap.',
     fields:[N('claim','Claim amount','AED',1500,{min:0}), N('ded','Deductible','AED',100,{min:0}), N('co','Co-insurance','%',20,{min:0,max:100}), N('cap','Co-pay cap','AED',0,{min:0})],
     run:({claim, ded, co, cap}) => { const d = Math.min(ded, claim), coins = (claim - d) * co / 100; let pt = d + coins; const capped = cap > 0 && pt > cap; if (capped) pt = cap;
       return {caption:'Patient pays', value:aed(pt), formula:`${fix(d)} + (${fix(claim)} − ${fix(d)}) × ${grp(co, 4)}%${capped ? `, capped at ${fix(cap)}` : ''} = ${fix(pt)}`,
               grid:[['Payer pays', fix(claim - pt)], ['Deductible', fix(d)], ['Co-insurance', fix(coins)]]}; }},
    {id:'scenario', cat:'rcm', name:'Scenario compare', desc:'Compare two revision scenarios on the same base.',
     fields:[N('b','Base amount','AED',100000,{min:0}), N('a','Scenario A','%',3), N('c','Scenario B','%',5)],
     run:({b, a, c}) => { const A = b * (1 + a / 100), B = b * (1 + c / 100);
       return {caption:'Gap, B minus A', value:signed(B - A, aed), formula:`${fix(b)} × (${grp(c, 4)}% − ${grp(a, 4)}%) = ${fix(B - A)}`, grid:[['Scenario A', fix(A)], ['Scenario B', fix(B)]]}; }},
    {id:'denial', cat:'rcm', name:'Denial rate', desc:'Share of submitted claims denied by payers.',
     fields:[N('s','Claims submitted','claims',1200,{min:1,int:true}), N('d','Claims denied','claims',84,{min:0,int:true})],
     run:({s, d}) => { need(d <= s, 'Denied claims cannot exceed submitted claims.'); const r = d / s * 100;
       return {caption:'Denial rate', value:pct(r), formula:`${grp(d, 0)} ÷ ${grp(s, 0)} × 100 = ${grp(r, 2)}%`, grid:[['Accepted', grp(s - d, 0)]], status:band(r, 5, 10)}; }},
    {id:'ncr', cat:'rcm', name:'Net collection rate', desc:'Payments collected out of what you could collect after contractual adjustments.',
     fields:[N('pay','Payments','AED',920000,{min:0}), N('ch','Charges','AED',1250000,{min:0}), N('adj','Contractual adjustments','AED',290000,{min:0})],
     run:({pay, ch, adj}) => { need(ch > adj, 'Charges must be greater than adjustments.'); const r = pay / (ch - adj) * 100;
       return {caption:'Net collection rate', value:pct(r), formula:`${fix(pay)} ÷ (${fix(ch)} − ${fix(adj)}) × 100 = ${grp(r, 2)}%`,
               grid:[['Collectible', fix(ch - adj)], ['Uncollected', fix(ch - adj - pay)]],
               status:r >= 95 ? {label:'On target', kind:'success'} : r >= 90 ? {label:'Watch', kind:'amber'} : {label:'Low', kind:'danger'}}; }},
    {id:'ar-days', cat:'rcm', name:'Days in A/R', desc:'How many days of charges sit in accounts receivable.',
     fields:[N('ar','Total A/R','AED',1800000,{min:0}), N('ch','Charges in period','AED',4500000,{min:0}), N('days','Days in period','days',90,{min:1,int:true})],
     run:({ar, ch, days}) => { need(ch > 0, 'Charges must be above 0.'); const daily = ch / days, r = ar / daily;
       return {caption:'Days in A/R', value:`${grp(r, 1)} days`, formula:`${fix(ar)} ÷ (${fix(ch)} ÷ ${days}) = ${grp(r, 2)}`, grid:[['Average daily charge', fix(daily)]], status:band(r, 40, 50)}; }},

    {id:'growth', cat:'plan', name:'Budget growth', desc:'Project a budget forward at a steady annual growth rate.',
     fields:[N('b','Current budget','AED',2000000,{min:0}), N('g','Growth','%',6), N('y','Years','yrs',3,{min:0,max:100,int:true})],
     run:({b, g, y}) => { const v = b * Math.pow(1 + g / 100, y);
       return {caption:`Budget in year ${y}`, value:aed(v), formula:`${fix(b)} × (1 + ${grp(g, 4)}%)^${y} = ${fix(v)}`, grid:[['Increase', signed(v - b, fix)]]}; }},
    {id:'break-even', cat:'plan', name:'Break-even volume', desc:'Cases needed to cover fixed costs at a given price and variable cost.',
     fields:[N('f','Fixed costs','AED',300000,{min:0}), N('p','Price per case','AED',1200,{min:0}), N('v','Variable cost per case','AED',700,{min:0})],
     run:({f, p, v}) => { need(p > v, 'Price must be above variable cost.'); const n = f / (p - v);
       return {caption:'Break-even cases', value:grp(Math.ceil(n), 0), formula:`${fix(f)} ÷ (${fix(p)} − ${fix(v)}) = ${grp(n, 2)}`,
               grid:[['Margin per case', fix(p - v)], ['Break-even revenue', fix(Math.ceil(n) * p)]]}; }},
    {id:'period', cat:'plan', name:'Monthly and annual', desc:'Convert an amount between per day, per month and per year (365 days).',
     fields:[N('a','Amount','AED',15000), Sel('per','Amount is',['Per month','Per year','Per day'])],
     run:({a, per}) => { const y = per === 'Per year' ? a : per === 'Per month' ? a * 12 : a * 365, m = y / 12, d = y / 365;
       if (per === 'Per year') return {caption:'Per month', value:aed(m), formula:`${fix(a)} ÷ 12 = ${fix(m)}`, grid:[['Per year', fix(y)], ['Per day', fix(d)]]};
       return {caption:'Per year', value:aed(y), formula:`${fix(a)} × ${per === 'Per month' ? 12 : 365} = ${fix(y)}`, grid:[['Per month', fix(m)], ['Per day', fix(d)]]}; }},

    {id:'usd', cat:'tools', name:'AED and USD', desc:'Convert at the fixed peg of 3.6725 AED per US dollar.',
     fields:[N('a','Amount','',1000), Sel('dir','Direction',['AED to USD','USD to AED'])],
     run:({a, dir}) => dir === 'AED to USD'
       ? {caption:'US dollars', value:`USD ${fix(a / 3.6725)}`, formula:`${fix(a)} ÷ 3.6725 = ${fix(a / 3.6725)}`}
       : {caption:'UAE dirhams', value:aed(a * 3.6725), formula:`${fix(a)} × 3.6725 = ${fix(a * 3.6725)}`}},
    {id:'round', cat:'tools', name:'Rounding', desc:'Round a figure to a set number of decimals.',
     fields:[N('v','Value','',1234.5678), N('d','Decimals','',2,{min:0,max:10,int:true}), Sel('mode','Mode',['Nearest','Up','Down'])],
     run:({v, d, mode}) => { const k = 10 ** d, f = {Nearest:Math.round, Up:Math.ceil, Down:Math.floor}[mode], r = f(+(v * k).toPrecision(15)) / k;
       return {caption:'Rounded', value:fix(r, d), formula:`${mode.toLowerCase()}(${grp(v, 10)}, ${d} decimals) = ${fix(r, d)}`}; }},
    {id:'unit', cat:'tools', name:'Unit price', desc:'Price per unit from a total and a quantity.',
     fields:[N('t','Total','AED',4860,{min:0}), N('qty','Quantity','units',36,{min:0})],
     run:({t, qty}) => { need(qty > 0, 'Quantity must be above 0.');
       return {caption:'Per unit', value:aed(t / qty), formula:`${fix(t)} ÷ ${grp(qty, 4)} = ${fix(t / qty)}`}; }},
  ];

  const SV = {cat:load('hub.cat', 'rcm'), calc:load('hub.calc', 'tariff'), values:load('hub.values', {}), favs:new Set(load('hub.favs', []))};
  const calcsIn = cat => cat === 'fav' ? CALCS.filter(c => SV.favs.has(c.id)) : CALCS.filter(c => c.cat === cat);
  const specId = (c, f) => `hf-${c.id}-${f.id}`;
  function defaultValue(f){
    if (f.type !== 'date') return f.def;
    return f.def === 'today' ? todayISO() : iso(today() + parseInt(f.def, 10) * DAY);
  }
  const specsFor = c => c.fields.map(f => ({...f, id:specId(c, f), key:f.id,
    value:SV.values[c.id]?.[f.id] ?? defaultValue(f), options:f.options && f.options.map(o => [o, o])}));

  const single = {
    render(root){
      if (!CATS.some(([id]) => id === SV.cat)) SV.cat = 'rcm';
      const list = calcsIn(SV.cat), calc = list.find(c => c.id === SV.calc) || list[0];
      if (calc) SV.calc = calc.id;
      const fav = calc && SV.favs.has(calc.id);
      root.innerHTML = `<div class="h-wrap">
        <div class="h-cats" role="tablist" aria-label="Categories">${CATS.map(([id, n]) =>
          `<button role="tab" aria-selected="${id === SV.cat}" class="${id === SV.cat ? 'on' : ''}" data-cat="${id}">${id === 'fav' ? '<span class="star">★</span> ' : ''}${n}</button>`).join('')}</div>
        ${list.length ? `<div class="h-pills" aria-label="Calculators">${list.map(c => `<button class="${c.id === SV.calc ? 'on' : ''}" data-calc="${c.id}" aria-pressed="${c.id === SV.calc}">${esc(c.name)}</button>`).join('')}</div>` : ''}
        ${calc ? `<div class="h-split">
          <div class="h-card" data-form="${calc.id}">
            <div class="h-head"><h2>${esc(calc.name)}</h2><button class="h-star${fav ? ' on' : ''}" data-fav="${calc.id}" aria-pressed="${fav}" title="${fav ? 'Remove from favourites' : 'Add to favourites'}" aria-label="Favourite">${fav ? '★' : '☆'}</button></div>
            <p class="h-desc">${esc(calc.desc)}</p>
            <div class="h-fields">${specsFor(calc).map(field).join('')}</div>
            <div class="h-row h-actions"><button class="h-btn g" data-reset="${calc.id}">Reset</button></div>
          </div>
          <div class="h-result" id="h-result" aria-live="polite"></div></div>`
        : `<div class="h-card"><h2>No favourites yet</h2><p class="h-desc">Open any calculator and select the star to keep it here.</p></div>`}
      </div>`;
      if (calc) single.update(calc);
    },
    update(calc){
      const vals = readForm(specsFor(calc));
      let r;
      if (!vals) r = {caption:'Waiting for input', value:'—', formula:'Fix the highlighted fields to see the formula.'};
      else {
        try { r = calc.run(vals); }
        catch (e){ if (!(e instanceof HubError)) throw e; r = {caption:'Cannot calculate', value:'—', formula:e.message}; }
        if (/NaN|∞|Invalid Date/.test(r.value + r.formula))
          r = {caption:'Cannot calculate', value:'—', formula:'These inputs give a result that is too large or undefined.'};
      }
      q('#h-result').innerHTML = resultMarkup(r, r.value !== '—');
    },
    click(e){
      const t = e.target;
      const cat = t.closest('[data-cat]'), calc = t.closest('[data-calc]'), fav = t.closest('[data-fav]'), reset = t.closest('[data-reset]');
      if (cat){ SV.cat = cat.dataset.cat; SV.calc = calcsIn(SV.cat)[0]?.id ?? SV.calc; }
      else if (calc) SV.calc = calc.dataset.calc;
      else if (fav){ const id = fav.dataset.fav; SV.favs.has(id) ? SV.favs.delete(id) : SV.favs.add(id); save('hub.favs', [...SV.favs]); }
      else if (reset){ delete SV.values[reset.dataset.reset]; save('hub.values', SV.values); }
      else return;
      save('hub.cat', SV.cat); save('hub.calc', SV.calc);
      single.render(q('#hub-root'));
    },
    input(e){
      const form = e.target.closest('[data-form]'), box = e.target.closest('[data-field]');
      if (!form || !box) return;
      const calc = CALCS.find(c => c.id === form.dataset.form);
      const f = calc.fields.find(f => specId(calc, f) === box.dataset.field);
      (SV.values[calc.id] ??= {})[f.id] = e.target.value;
      save('hub.values', SV.values);
      single.update(calc);
    },
  };
  single.change = single.input;

  /* =========================================================
     Bulk file
     ========================================================= */
  const BULK_OPS = {
    'Increase by %':(x, p) => x * (1 + p / 100),
    'Decrease by %':(x, p) => x * (1 - p / 100),
    'Add VAT at %':(x, p) => x * (1 + p / 100),
    'Remove VAT at %':(x, p) => x / (1 + p / 100),
    'Multiply by':(x, p) => x * p,
    'Round to decimals':(x, p) => Math.round(+(x * 10 ** p).toPrecision(15)) / 10 ** p,
  };
  const BK = {name:'', t:null, col:0, op:'Increase by %', val:'5', out:null};
  const bulkUnit = () => BK.op.endsWith('%') ? '%' : BK.op.startsWith('Round') ? 'dp' : '×';
  const bulk = {
    render(root){
      const t = BK.t;
      root.innerHTML = `<div class="h-wrap"><div class="h-card">
        <h2>Apply a calculation to a whole file</h2>
        <p class="h-desc">Use this for a tariff uplift or VAT across a price list. Save Excel sheets as CSV first.</p>
        ${dropZone('bulk', {sample:true})}
        ${t ? `<div class="h-row" style="margin-top:var(--space-4)"><span class="h-badge">${esc(BK.name)}</span><span class="h-cap" style="margin:0">${grp(t.rows.length, 0)} rows, ${t.header.length} columns</span></div>
          <div class="h-fields">
            ${field({id:'bk-col', label:'Amount column', type:'select', value:BK.col, options:numericCols(t).map(i => [i, t.header[i]])})}
            ${field({id:'bk-op', label:'Calculation', type:'select', value:BK.op, options:Object.keys(BULK_OPS).map(k => [k, k])})}
            ${field({id:'bk-val', label:'Value', type:'num', value:BK.val, unit:bulkUnit()})}
          </div>
          <div class="h-row h-actions"><button class="h-btn p" data-act="bk-export">Export CSV</button><button class="h-btn g" data-act="bk-clear">Clear</button></div>` : ''}
      </div><div id="h-out" style="display:flex;flex-direction:column;gap:var(--space-4)"></div></div>`;
      if (t) bulk.update();
    },
    update(){
      const o = q('#h-out');
      const isRound = BK.op.startsWith('Round');
      const r = readForm([{id:'bk-val', label:'Value', type:'num', ...(isRound ? {min:0, max:10, int:true} : {})}]);
      if (!r){ o.innerHTML = ''; BK.out = null; return; }
      const p = r['bk-val'], f = BULK_OPS[BK.op], t = BK.t, col = +BK.col;
      let before = 0, after = 0, skipped = 0;
      BK.out = t.rows.map(row => {
        const x = num(row[col]);
        if (Number.isNaN(x)){ skipped++; return null; }
        const y = f(x, p); before += x; after += y; return y;
      });
      const status = (y, x) => y === null ? ['Missing', 'amber'] : Math.abs(y - x) < 0.005 ? ['Unchanged', 'neutral'] : y > x ? ['Increase', 'teal'] : ['Decrease', 'success'];
      const shown = t.rows.slice(0, 200);
      const opText = BK.op.endsWith('%') ? `${BK.op.slice(0, -2)} ${grp(p, 6)}%` : isRound ? `Round to ${p} decimals` : `Multiply by ${grp(p, 6)}`;
      o.innerHTML = `<div class="h-result">${resultMarkup({caption:`New total of ${t.header[col]}`, value:fix(after),
          formula:`${opText}: ${fix(before)} → ${fix(after)} (${signed(after - before, fix)})`,
          grid:[['Rows changed', grp(t.rows.length - skipped, 0)], ['Skipped', grp(skipped, 0)], ['Change', before ? signed((after - before) / before * 100, pct) : 'n/a']]})}</div>
        <div class="h-card"><h2>Preview</h2>${table([...t.header.map((h, i) => [h, i === col]), [`New ${t.header[col]}`, true], ['Status', false]],
          shown.map((row, i) => [...row.map((c, j) => ({v:c, n:j === col})), {v:BK.out[i] === null ? '' : fix(BK.out[i], isRound ? p : 2), n:true},
            {pill:status(BK.out[i], num(row[col]))}]))}
          ${t.rows.length > 200 ? `<p class="h-cap">Showing the first 200 of ${grp(t.rows.length, 0)} rows. The export includes every row.</p>` : ''}</div>`;
    },
    async files(key, files){
      try { BK.t = await readCSVFile(files[0]); BK.name = files[0].name; }
      catch (e){ banner(e.message); return; }
      bulk.afterLoad();
    },
    afterLoad(){
      const nums = numericCols(BK.t);
      if (!nums.length){ BK.t = null; bulk.render(q('#hub-root')); banner('No column in that file holds numbers.'); return; }
      BK.col = pickCol(BK.t, /price|tariff|amount|rate|fee|cost|total/i, nums);
      bulk.render(q('#hub-root'));
    },
    click(e){
      const t = e.target;
      if (t.closest('[data-sample]')){ BK.t = structuredClone(SAMPLE_PRICES); BK.name = 'sample-price-list.csv'; bulk.afterLoad(); return; }
      const a = t.closest('[data-act]')?.dataset.act;
      if (a === 'bk-clear'){ BK.t = null; BK.out = null; bulk.render(q('#hub-root')); }
      if (a === 'bk-export' && BK.out){
        const isRound = BK.op.startsWith('Round'), p = num(BK.val), col = +BK.col;
        const rows = BK.t.rows.map((r, i) => [...r, BK.out[i] === null ? '' : BK.out[i].toFixed(isRound ? p : 2)]);
        download(BK.name.replace(/\.(csv|txt)$/i, '') + '-calculated.csv', csvBlob([...BK.t.header, `New ${BK.t.header[col]}`], rows));
      }
    },
    input(e){ if (e.target.id === 'bk-val'){ BK.val = e.target.value; bulk.update(); } },
    change(e){
      if (e.target.id === 'bk-col'){ BK.col = +e.target.value; bulk.update(); }
      if (e.target.id === 'bk-op'){ BK.op = e.target.value; q('[data-field="bk-val"] .h-unit').textContent = bulkUnit(); bulk.update(); }
    },
  };

  /* =========================================================
     Compare
     ========================================================= */
  const CP = {a:null, b:null, filter:'All'};
  const STATUS_KIND = {Increase:'teal', Decrease:'success', Unchanged:'neutral', Missing:'amber', New:'teal'};
  function side(name, t){
    const nums = numericCols(t), priceCands = nums.filter(i => i !== 0);
    return {name, t, code:0, price:pickCol(t, /price|tariff|amount|rate|fee|cost/i, priceCands.length ? priceCands : nums),
            service:t.header.findIndex((h, i) => i !== 0 && /service|desc|name|procedure|item/i.test(h))};
  }
  function compareRows(){
    const index = s => {
      const m = new Map();
      for (const r of s.t.rows){ const k = r[s.code]; if (k) m.set(k, {s:s.service >= 0 ? r[s.service] : '', p:num(r[s.price])}); }
      return m;
    };
    const A = index(CP.a), B = index(CP.b), rows = [];
    for (const [k, a] of A){
      const b = B.get(k);
      if (!b || Number.isNaN(a.p) || Number.isNaN(b.p)){ rows.push({k, s:a.s || b?.s || '', c:a.p, p:b ? b.p : NaN, st:'Missing'}); continue; }
      const d = b.p - a.p;
      rows.push({k, s:a.s || b.s, c:a.p, p:b.p, d, dp:a.p ? d / a.p * 100 : null, st:Math.abs(d) < 0.005 ? 'Unchanged' : d > 0 ? 'Increase' : 'Decrease'});
    }
    for (const [k, b] of B) if (!A.has(k)) rows.push({k, s:b.s, c:NaN, p:b.p, st:'New'});
    const withPct = rows.filter(r => r.dp != null);
    const hi = withPct.reduce((m, r) => !m || r.dp > m.dp ? r : m, null), lo = withPct.reduce((m, r) => !m || r.dp < m.dp ? r : m, null);
    if (hi && hi.dp > 0) hi.mark = 'hi';
    if (lo && lo.dp < 0) lo.mark = 'lo';
    return rows;
  }
  const money = v => Number.isNaN(v) ? 'n/a' : fix(v);
  const compare = {
    render(root){
      const sideCard = (key, title, s) => `<div class="h-card"><h2>${title}</h2>
        ${dropZone(key, {sample:true})}
        ${s ? `<div class="h-row" style="margin-top:var(--space-4)"><span class="h-badge">${esc(s.name)}</span><span class="h-cap" style="margin:0">${grp(s.t.rows.length, 0)} rows</span></div>
          <div class="h-fields">
            ${field({id:`${key}-code`, label:'Code column', type:'select', value:s.code, options:s.t.header.map((h, i) => [i, h])})}
            ${field({id:`${key}-price`, label:'Price column', type:'select', value:s.price, options:s.t.header.map((h, i) => [i, h])})}
            ${field({id:`${key}-service`, label:'Service column', type:'select', value:s.service, options:[[-1, 'None'], ...s.t.header.map((h, i) => [i, h])]})}
          </div>` : ''}</div>`;
      root.innerHTML = `<div class="h-wrap">
        <p class="h-desc" style="margin:0">Compare two versions of a tariff or price list by service code. Save Excel sheets as CSV first.</p>
        <div class="h-split">${sideCard('cmp-a', 'Current version', CP.a)}${sideCard('cmp-b', 'Proposed version', CP.b)}</div>
        <div id="h-out" style="display:flex;flex-direction:column;gap:var(--space-4)"></div></div>`;
      compare.update();
    },
    update(){
      const o = q('#h-out');
      if (!CP.a || !CP.b){ o.innerHTML = ''; return; }
      const rows = compareRows(), counts = {};
      for (const r of rows) counts[r.st] = (counts[r.st] || 0) + 1;
      const matched = rows.filter(r => r.dp !== undefined);
      const sc = matched.reduce((n, r) => n + r.c, 0), sp = matched.reduce((n, r) => n + r.p, 0);
      const ch = sc ? (sp - sc) / sc * 100 : 0;
      const filters = ['All', 'Increase', 'Decrease', 'Unchanged', 'Missing', 'New'].filter(f => f === 'All' || counts[f]);
      if (!filters.includes(CP.filter)) CP.filter = 'All';
      const shown = rows.filter(r => CP.filter === 'All' || r.st === CP.filter);
      o.innerHTML = `<div class="h-result">${resultMarkup({caption:'Weighted change on matched codes', value:signed(ch, pct),
          formula:`(${fix(sp)} − ${fix(sc)}) ÷ ${fix(sc)} × 100 over ${grp(matched.length, 0)} matched codes = ${grp(ch, 2)}%`,
          grid:[['Increases', grp(counts.Increase || 0, 0)], ['Decreases', grp(counts.Decrease || 0, 0)], ['Missing or new', grp((counts.Missing || 0) + (counts.New || 0), 0)]]})}</div>
        <div class="h-card"><div class="h-head"><h2>Line by line</h2><button class="h-btn s" data-act="cmp-export">Export CSV</button></div>
          <div class="h-pills" style="margin-top:var(--space-3)">${filters.map(f => `<button class="${f === CP.filter ? 'on' : ''}" data-filter="${f}" aria-pressed="${f === CP.filter}">${f} (${f === 'All' ? rows.length : counts[f]})</button>`).join('')}</div>
          ${shown.length ? table([['Code'], ['Service'], ['Current', true], ['Proposed', true], ['Change', true], ['Change %', true], ['Status']],
            shown.map(r => [{v:r.k}, {v:r.s}, {v:money(r.c), n:true}, {v:money(r.p), n:true},
              {v:r.d === undefined ? '' : signed(r.d, fix), n:true},
              {v:r.dp == null ? '' : signed(r.dp, pct), n:true, cls:r.mark || '', note:r.mark === 'hi' ? 'Highest' : r.mark === 'lo' ? 'Lowest' : ''},
              {pill:[r.st, STATUS_KIND[r.st]]}]))
            : '<p class="h-empty">No rows match this filter.</p>'}</div>`;
      compare.rows = rows;
    },
    async files(key, files){
      let t;
      try { t = await readCSVFile(files[0]); } catch (e){ banner(e.message); return; }
      CP[key === 'cmp-a' ? 'a' : 'b'] = side(files[0].name, t);
      compare.render(q('#hub-root'));
    },
    click(e){
      const t = e.target;
      if (t.closest('[data-sample]')){
        CP.a = side('sample-current.csv', structuredClone(SAMPLE_PRICES));
        CP.b = side('sample-proposed.csv', structuredClone(SAMPLE_PROPOSED));
        compare.render(q('#hub-root')); return;
      }
      const f = t.closest('[data-filter]');
      if (f){ CP.filter = f.dataset.filter; compare.update(); return; }
      if (t.closest('[data-act="cmp-export"]') && compare.rows)
        download('tariff-comparison.csv', csvBlob(['Code', 'Service', 'Current', 'Proposed', 'Change', 'Change %', 'Status'],
          compare.rows.map(r => [r.k, r.s, Number.isNaN(r.c) ? '' : r.c.toFixed(2), Number.isNaN(r.p) ? '' : r.p.toFixed(2),
            r.d === undefined ? '' : r.d.toFixed(2), r.dp == null ? '' : r.dp.toFixed(2), r.st])));
    },
    change(e){
      const m = /^(cmp-[ab])-(code|price|service)$/.exec(e.target.id);
      if (!m) return;
      CP[m[1] === 'cmp-a' ? 'a' : 'b'][m[2]] = +e.target.value;
      compare.update();
    },
  };

  /* =========================================================
     Payer
     ========================================================= */
  const PY = {list:load('hub.payers', []), check:load('hub.check', {payer:'', gross:'1000', date:''})};
  const PAYER_FORM = [
    {id:'py-name', key:'name', label:'Payer name', type:'text', value:'', required:true},
    {id:'py-start', key:'start', label:'Contract start', type:'date', value:''},
    {id:'py-end', key:'end', label:'Contract end', type:'date', value:''},
    {id:'py-notice', key:'notice', label:'Notice period', type:'num', unit:'days', value:'90', min:0, max:3650, int:true},
    {id:'py-disc', key:'disc', label:'Discount off tariff', type:'num', unit:'%', value:'10', min:0, max:100},
    {id:'py-terms', key:'terms', label:'Payment terms', type:'num', unit:'days', value:'45', min:0, max:3650, int:true},
  ];
  const savePayers = () => save('hub.payers', PY.list);
  const contractStatus = c => noticeStatus(toUTC(c.end), c.notice);
  function samplePayers(){
    const t = today(), d = n => iso(t + n * DAY);
    return [
      {name:'Daman Enhanced', start:d(-300), end:d(65), notice:90, disc:12, terms:45},
      {name:'AXA Gulf', start:d(-200), end:d(160), notice:90, disc:10, terms:30},
      {name:'Neuron TPA', start:d(-400), end:d(-12), notice:60, disc:8, terms:60},
      {name:'NAS Network', start:d(-100), end:d(400), notice:120, disc:15, terms:45},
    ];
  }
  const payer = {
    render(root){
      const t = today();
      const form = PAYER_FORM.map(s => ({...s, value:s.type === 'date' ? iso(s.id === 'py-start' ? t : t + 365 * DAY) : s.value}));
      const sorted = [...PY.list].sort((a, b) => contractStatus(a).deadline - contractStatus(b).deadline);
      if (!PY.list.some(c => c.name === PY.check.payer)) PY.check.payer = PY.list[0]?.name ?? '';
      root.innerHTML = `<div class="h-wrap">
        <div class="h-split">
          <div class="h-card"><h2>Add a payer contract</h2>
            <p class="h-desc">Track contract dates, notice windows, discounts and payment terms.</p>
            <div class="h-fields">${form.map(field).join('')}</div>
            <div class="h-row h-actions"><button class="h-btn p" data-act="py-add">Add contract</button>${PY.list.length ? '' : '<button class="h-btn g" data-act="py-sample">Load sample contracts</button>'}</div>
          </div>
          <div class="h-card"><h2>Price check</h2>
            <p class="h-desc">Net price and payment due date for one service under a contract.</p>
            ${PY.list.length ? `<div class="h-fields">
                ${field({id:'pc-payer', label:'Payer', type:'select', value:PY.check.payer, options:PY.list.map(c => [c.name, c.name])})}
                ${field({id:'pc-gross', label:'Tariff price', type:'num', unit:'AED', value:PY.check.gross})}
                ${field({id:'pc-date', label:'Service date', type:'date', value:PY.check.date || todayISO()})}
              </div><div class="h-result" id="pc-result" style="margin-top:var(--space-4)" aria-live="polite"></div>`
              : '<p class="h-empty">Add a contract to check prices.</p>'}
          </div>
        </div>
        <div class="h-card"><div class="h-head"><h2>Contracts</h2>${PY.list.length ? '<button class="h-btn s" data-act="py-export">Export CSV</button>' : ''}</div>
          ${PY.list.length ? table([['Payer'], ['Start'], ['End'], ['Notice by'], ['Discount', true], ['Terms', true], ['Status'], ['']],
              sorted.map(c => { const s = contractStatus(c), i = PY.list.indexOf(c);
                return [{v:c.name}, {v:fmtDate(toUTC(c.start))}, {v:fmtDate(toUTC(c.end))}, {v:fmtDate(s.deadline)},
                  {v:pct(c.disc), n:true}, {v:`${c.terms} days`, n:true}, {pill:[s.label, s.kind]},
                  {html:`<button class="h-btn g sm" data-remove="${i}" aria-label="Remove ${esc(c.name)}">Remove</button>`}]; }))
            : '<p class="h-empty">No contracts yet.</p>'}
        </div></div>`;
      if (PY.list.length) payer.check();
    },
    check(){
      const v = readForm([{id:'pc-gross', key:'gross', label:'Tariff price', type:'num', min:0}, {id:'pc-date', key:'date', label:'Service date', type:'date'}]);
      const el = q('#pc-result'), c = PY.list.find(c => c.name === q('#pc-payer').value);
      if (!v || !c){ el.innerHTML = resultMarkup({caption:'Waiting for input', value:'—', formula:'Fix the highlighted fields to see the formula.'}, false); return; }
      const net = v.gross * (1 - c.disc / 100), due = v.date + c.terms * DAY, start = toUTC(c.start), end = toUTC(c.end);
      const covered = v.date >= start && v.date <= end;
      el.innerHTML = resultMarkup({caption:`Net price, ${c.name}`, value:aed(net),
        formula:`${fix(v.gross)} × (1 − ${grp(c.disc, 4)}%) = ${fix(net)}`,
        grid:[['Discount', fix(v.gross - net)], ['Payment due', fmtDate(due)]],
        status:covered ? {label:'In contract dates', kind:'success'} : {label:'Outside contract dates', kind:'danger'}});
    },
    click(e){
      const t = e.target, a = t.closest('[data-act]')?.dataset.act, rm = t.closest('[data-remove]');
      if (rm){ PY.list.splice(+rm.dataset.remove, 1); savePayers(); payer.render(q('#hub-root')); return; }
      if (a === 'py-sample'){ PY.list = samplePayers(); savePayers(); payer.render(q('#hub-root')); return; }
      if (a === 'py-export'){
        download('payer-contracts.csv', csvBlob(['Payer', 'Start', 'End', 'Notice period (days)', 'Notice by', 'Discount %', 'Payment terms (days)', 'Status'],
          PY.list.map(c => { const s = contractStatus(c); return [c.name, c.start, c.end, c.notice, iso(s.deadline), c.disc, c.terms, s.label]; })));
        return;
      }
      if (a === 'py-add'){
        const v = readForm(PAYER_FORM);
        if (!v) return;
        if (v.end <= v.start){ banner('The contract end date must be after the start date.'); return; }
        if (PY.list.some(c => c.name.toLowerCase() === v.name.toLowerCase())){ banner(`A contract for ${v.name} already exists. Remove it first to replace it.`); return; }
        PY.list.push({name:v.name, start:iso(v.start), end:iso(v.end), notice:v.notice, disc:v.disc, terms:v.terms});
        PY.check.payer = v.name;
        savePayers(); payer.render(q('#hub-root'));
      }
    },
    input(e){
      if (!/^pc-/.test(e.target.id)) return;
      PY.check = {payer:q('#pc-payer').value, gross:q('#pc-gross').value, date:q('#pc-date').value};
      save('hub.check', PY.check);
      payer.check();
    },
  };
  payer.change = payer.input;

  /* =========================================================
     Budget
     ========================================================= */
  const BG = {lines:load('hub.budget', []), growth:load('hub.growth', '5')};
  const BUDGET_FORM = [
    {id:'bg-name', key:'name', label:'Budget line', type:'text', value:'', required:true},
    {id:'bg-budget', key:'budget', label:'Budget', type:'num', unit:'AED', value:'', min:0},
    {id:'bg-actual', key:'actual', label:'Actual to date', type:'num', unit:'AED', value:'', min:0},
  ];
  const budgetStatus = used => used > 100 ? ['Over budget', 'danger'] : used >= 90 ? ['Near limit', 'amber'] : ['Under budget', 'success'];
  const budget = {
    render(root){
      root.innerHTML = `<div class="h-wrap">
        <div class="h-split">
          <div class="h-card"><h2>Add a budget line</h2>
            <p class="h-desc">Compare spend to date with the budget for each cost line.</p>
            <div class="h-fields">${BUDGET_FORM.map(field).join('')}</div>
            <div class="h-row h-actions"><button class="h-btn p" data-act="bg-add">Add line</button>${BG.lines.length ? '' : '<button class="h-btn g" data-act="bg-sample">Load sample budget</button>'}</div>
          </div>
          <div class="h-result" id="bg-result" aria-live="polite"></div>
        </div>
        <div class="h-card"><div class="h-head"><h2>Budget lines</h2>
          <div class="h-row">${field({id:'bg-growth', label:'Next-year growth', type:'num', unit:'%', value:BG.growth})}</div></div>
          <div id="bg-table"></div>
          ${BG.lines.length ? '<div class="h-row h-actions"><button class="h-btn s" data-act="bg-export">Export CSV</button></div>' : ''}
        </div></div>`;
      budget.update();
    },
    update(){
      const g = readForm([{id:'bg-growth', key:'g', label:'Growth', type:'num', min:-100}]);
      const growth = g ? g.g : 0;
      const L = BG.lines, tb = L.reduce((n, l) => n + l.budget, 0), ta = L.reduce((n, l) => n + l.actual, 0);
      const used = tb ? ta / tb * 100 : 0, over = L.filter(l => l.actual > l.budget).length;
      q('#bg-result').innerHTML = L.length
        ? resultMarkup({caption:'Remaining budget', value:aed(tb - ta), formula:`${fix(tb)} − ${fix(ta)} = ${fix(tb - ta)}`,
            grid:[['Used', pct(used)], ['Lines over', grp(over, 0)], ['Next year', fix(tb * (1 + growth / 100))]],
            status:{label:budgetStatus(used)[0], kind:budgetStatus(used)[1]}})
        : resultMarkup({caption:'Remaining budget', value:'—', formula:'Add a budget line to see the totals.'}, false);
      q('#bg-table').innerHTML = L.length ? table([['Line'], ['Budget', true], ['Actual', true], ['Variance', true], ['Used', true], ['Progress'], ['Status'], ['Next year', true], ['']],
        [...L.map((l, i) => { const u = l.budget ? l.actual / l.budget * 100 : (l.actual ? Infinity : 0);
          return [{v:l.name}, {v:fix(l.budget), n:true}, {v:fix(l.actual), n:true}, {v:signed(l.budget - l.actual, fix), n:true},
            {v:Number.isFinite(u) ? pct(u) : 'n/a', n:true},
            {html:`<div class="h-bar" role="img" aria-label="${Number.isFinite(u) ? grp(u, 0) : 100}% used"><i style="width:${Math.min(100, Number.isFinite(u) ? u : 100)}%"></i></div>`},
            {pill:budgetStatus(u)}, {v:fix(l.budget * (1 + growth / 100)), n:true},
            {html:`<button class="h-btn g sm" data-remove="${i}" aria-label="Remove ${esc(l.name)}">Remove</button>`}]; }),
          [{v:'Total'}, {v:fix(tb), n:true}, {v:fix(ta), n:true}, {v:signed(tb - ta, fix), n:true}, {v:pct(used), n:true},
            {html:`<div class="h-bar"><i style="width:${Math.min(100, used)}%"></i></div>`}, {v:''}, {v:fix(tb * (1 + growth / 100)), n:true}, {v:''}]],
        L.map(() => '').concat('tot'))
        : '<p class="h-empty">No budget lines yet.</p>';
    },
    click(e){
      const t = e.target, a = t.closest('[data-act]')?.dataset.act, rm = t.closest('[data-remove]');
      const persist = () => { save('hub.budget', BG.lines); budget.render(q('#hub-root')); };
      if (rm){ BG.lines.splice(+rm.dataset.remove, 1); persist(); return; }
      if (a === 'bg-sample'){
        BG.lines = [{name:'Clinical staff', budget:4200000, actual:3150000}, {name:'Medical supplies', budget:950000, actual:910000},
                    {name:'Pharmacy', budget:1300000, actual:1420000}, {name:'Facilities', budget:600000, actual:380000},
                    {name:'IT and systems', budget:450000, actual:290000}];
        persist(); return;
      }
      if (a === 'bg-add'){ const v = readForm(BUDGET_FORM); if (!v) return; BG.lines.push(v); persist(); return; }
      if (a === 'bg-export'){
        const g = num(BG.growth) || 0;
        download('budget.csv', csvBlob(['Line', 'Budget', 'Actual', 'Variance', 'Used %', 'Status', 'Next year'],
          BG.lines.map(l => [l.name, l.budget.toFixed(2), l.actual.toFixed(2), (l.budget - l.actual).toFixed(2),
            l.budget ? (l.actual / l.budget * 100).toFixed(1) : '', budgetStatus(l.budget ? l.actual / l.budget * 100 : 0)[0], (l.budget * (1 + g / 100)).toFixed(2)])));
      }
    },
    input(e){ if (e.target.id === 'bg-growth'){ BG.growth = e.target.value; save('hub.growth', BG.growth); budget.update(); } },
  };

  /* =========================================================
     Compress
     ========================================================= */
  const CRC = Array.from({length:256}, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function deflateRaw(bytes){
    const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function shrinkImage(file, maxSide, quality){
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    if (file.type === 'image/jpeg'){ g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
    g.drawImage(bmp, 0, 0, w, h); bmp.close();
    return new Promise(r => cv.toBlob(r, file.type, quality / 100));
  }
  function buildZip(entries){
    const enc = new TextEncoder(), now = new Date(), parts = [], central = [];
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let offset = 0;
    for (const e of entries){
      const name = enc.encode(e.name), body = e.method === 8 ? e.comp : e.data;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, e.method, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, e.crc, true);
      lh.setUint32(18, body.length, true); lh.setUint32(22, e.data.length, true); lh.setUint16(26, name.length, true);
      parts.push(new Uint8Array(lh.buffer), name, body);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, e.method, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, e.crc, true);
      ch.setUint32(20, body.length, true); ch.setUint32(24, e.data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], {type:'application/zip'});
  }
  const CM = {items:[], shrink:load('hub.shrink', true), maxSide:'2000', quality:'80', busy:false, done:0, zip:null};
  const IMG = /^image\/(jpeg|png|webp)$/;
  const compress = {
    render(root){
      root.innerHTML = `<div class="h-wrap"><div class="h-card">
        <h2>Compress files</h2>
        <p class="h-desc">Shrink scans and images and bundle files into one ZIP for payer portal uploads. Files stay on this computer.</p>
        ${dropZone('cmp-files', {multiple:true})}
        <div class="h-fields">
          <label class="h-check"><input type="checkbox" id="cm-shrink"${CM.shrink ? ' checked' : ''}> Shrink images</label>
          ${field({id:'cm-side', label:'Longest side', type:'num', unit:'px', value:CM.maxSide})}
          ${field({id:'cm-quality', label:'Image quality', type:'num', unit:'%', value:CM.quality})}
        </div>
        <div class="h-row h-actions">
          <button class="h-btn p" data-act="cm-run"${CM.items.length && !CM.busy ? '' : ' disabled'}>Compress</button>
          <button class="h-btn s" data-act="cm-zip"${CM.zip && !CM.busy ? '' : ' disabled'}>Download ZIP</button>
          <button class="h-btn g" data-act="cm-clear"${CM.items.length && !CM.busy ? '' : ' disabled'}>Clear</button>
        </div>
      </div><div id="h-out" style="display:flex;flex-direction:column;gap:var(--space-4)"></div></div>`;
      compress.update();
    },
    update(){
      const o = q('#h-out');
      if (!CM.items.length){ o.innerHTML = ''; return; }
      const before = CM.items.reduce((n, it) => n + it.size, 0);
      const doneItems = CM.items.filter(it => it.out);
      const after = CM.items.reduce((n, it) => n + (it.out ? it.out.size : it.size), 0);
      let head = '';
      if (CM.busy) head = `<div class="h-card"><h2>Compressing ${CM.done} of ${CM.items.length}</h2>
        <div class="h-bar" style="margin-top:var(--space-3)" role="progressbar" aria-valuenow="${CM.done}" aria-valuemax="${CM.items.length}"><i style="width:${CM.done / CM.items.length * 100}%"></i></div></div>`;
      else if (CM.zip) head = `<div class="h-result">${resultMarkup({caption:'Total after compression', value:fmtSize(after),
          formula:`${fmtSize(before)} → ${fmtSize(after)}, saving ${before ? grp((before - after) / before * 100, 1) : 0}%`,
          grid:[['Files', grp(CM.items.length, 0)], ['Saved', fmtSize(Math.max(0, before - after))], ['ZIP size', fmtSize(CM.zip.size)]]}, false)}</div>`;
      o.innerHTML = head + `<div class="h-card"><h2>Files</h2>${table([['File'], ['Type'], ['Original', true], ['Compressed', true], ['Saving', true], ['Status']],
        CM.items.map(it => [{v:it.name}, {v:it.type || 'file'}, {v:fmtSize(it.size), n:true},
          {v:it.out ? fmtSize(it.out.size) : '', n:true}, {v:it.out ? pct((it.size - it.out.size) / Math.max(1, it.size) * 100) : '', n:true},
          {pill:it.status || ['Waiting', 'neutral']}]))}
        ${doneItems.length || CM.busy ? '' : `<p class="h-cap">${grp(CM.items.length, 0)} files, ${fmtSize(before)} in total. Select Compress to start.</p>`}</div>`;
    },
    files(key, files){
      const total = [...CM.items, ...files].reduce((n, f) => n + f.size, 0);
      if (total > 500 * 1048576){ banner('Add up to 500 MB of files at a time.'); return; }
      const names = new Set(CM.items.map(it => it.name));
      for (const file of files){
        let name = file.name, k = 2;
        while (names.has(name)) name = file.name.replace(/(\.[^.]*)?$/, m => ` (${k++})${m}`);
        names.add(name);
        CM.items.push({file, name, size:file.size, type:file.type, out:null, status:null});
      }
      CM.zip = null; CM.items.forEach(it => { it.out = null; it.status = null; });
      compress.render(q('#hub-root'));
    },
    async run(){
      const opts = readForm([{id:'cm-side', key:'side', label:'Longest side', type:'num', min:100, max:20000, int:true},
                             {id:'cm-quality', key:'quality', label:'Image quality', type:'num', min:10, max:100, int:true}]);
      if (!opts) return;
      CM.busy = true; CM.done = 0; CM.zip = null;
      compress.render(q('#hub-root'));
      const entries = [];
      for (const it of CM.items){
        try {
          let data = new Uint8Array(await it.file.arrayBuffer()), resized = false;
          if (CM.shrink && IMG.test(it.type)){
            const blob = await shrinkImage(it.file, opts.side, opts.quality).catch(() => null);
            if (blob && blob.size < data.length){ data = new Uint8Array(await blob.arrayBuffer()); resized = true; }
          }
          const comp = await deflateRaw(data), method = comp.length < data.length ? 8 : 0;
          entries.push({name:it.name, data, comp, method, crc:crc32(data)});
          it.out = {size:method === 8 ? comp.length : data.length};
          it.status = it.out.size < it.size * 0.98 ? [resized ? 'Resized' : 'Smaller', 'success'] : ['No gain', 'neutral'];
        } catch {
          it.out = null; it.status = ['Error', 'danger'];
        }
        CM.done++;
        compress.update();
      }
      CM.zip = entries.length ? buildZip(entries) : null;
      CM.busy = false;
      compress.render(q('#hub-root'));
    },
    click(e){
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'cm-run' && !CM.busy) compress.run();
      if (a === 'cm-zip' && CM.zip) download(`compressed-${todayISO()}.zip`, CM.zip);
      if (a === 'cm-clear'){ CM.items = []; CM.zip = null; compress.render(q('#hub-root')); }
    },
    input(e){
      if (e.target.id === 'cm-side') CM.maxSide = e.target.value;
      if (e.target.id === 'cm-quality') CM.quality = e.target.value;
    },
    change(e){ if (e.target.id === 'cm-shrink'){ CM.shrink = e.target.checked; save('hub.shrink', CM.shrink); } },
  };

  /* ---------- dispatcher ---------- */
  const MODES = {'hub-single':single, 'hub-bulk':bulk, 'hub-compare':compare, 'hub-payer':payer, 'hub-budget':budget, 'hub-compress':compress};
  let cur = null;
  function init(){
    const root = q('#hub-root');
    const guard = fn => e => { Promise.resolve().then(() => fn(e)).catch(err => banner(err instanceof HubError ? err.message : 'Something went wrong. Try again.')); };
    root.addEventListener('click', guard(e => {
      const pick = e.target.closest('[data-pick]');
      if (pick){ root.querySelector(`[data-file="${pick.dataset.pick}"]`).click(); return; }
      const cp = e.target.closest('[data-copy]');
      if (cp){
        const panel = cp.closest('.h-result');
        const text = [panel.querySelector('.h-rv').textContent, panel.querySelector('.h-rf').textContent].join('\n');
        navigator.clipboard.writeText(text).then(() => { cp.textContent = 'Copied'; setTimeout(() => cp.textContent = 'Copy result', 1200); }, () => {});
        return;
      }
      cur.click?.(e);
    }));
    root.addEventListener('input', guard(e => cur.input?.(e)));
    root.addEventListener('change', guard(e => {
      const fi = e.target.closest('[data-file]');
      if (fi){ const files = [...fi.files]; fi.value = ''; if (files.length) return cur.files(fi.dataset.file, files); return; }
      cur.change?.(e);
    }));
    root.addEventListener('dragover', e => { const d = e.target.closest('[data-drop]'); if (d){ e.preventDefault(); d.classList.add('over'); } });
    root.addEventListener('dragleave', e => { const d = e.target.closest('[data-drop]'); if (d && !d.contains(e.relatedTarget)) d.classList.remove('over'); });
    root.addEventListener('drop', e => {
      const d = e.target.closest('[data-drop]');
      if (!d) return;
      e.preventDefault(); d.classList.remove('over');
      const files = [...e.dataTransfer.files];
      if (files.length) guard(() => cur.files(d.dataset.drop, files))();
    });
    // Keep a stray file drop from navigating the window away.
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => e.preventDefault());
  }
  let ready = false;
  function render(id){
    if (!ready){ init(); ready = true; }
    cur = MODES[id];
    cur.render(q('#hub-root'));
  }
  return {render, modes:Object.keys(MODES), _test:{CALCS, parseCSV, buildZip, crc32, workdaysBetween, addWorkdays, noticeStatus, num}};
})();
