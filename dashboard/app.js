import { api } from './api.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (c) => (c == null ? '–' : new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(c / 100));
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '–');

const WORDS = {
  posted: 'Posted', review: 'To review', approved: 'Approved', rejected: 'Rejected', duplicate: 'Duplicate',
  connected: 'Connected', ready: 'Ready to test', needs_setup: 'Needs setup', planned: 'Planned',
};
const REASON = {
  reverse_charge_consistent: 'Reverse charge incomplete', vat_per_bucket: 'VAT does not match its rate', net_plus_vat: 'Net plus VAT is not the total',
  line_items_sum: 'Lines do not add up', line_amount: 'A line does not multiply out', vat_rate_allowed: 'VAT rate not allowed',
  invoice_number_present: 'No invoice number', exact_file: 'Same file twice', invoice_key: 'Already on file', near_match: 'Looks like one on file',
  not_an_invoice: 'Not an invoice', document_contains_instructions: 'Text aimed at the software', date_plausible: 'Date out of range',
  iban_changed: 'New bank account', iban_checksum: 'IBAN not valid', confidence_floor: 'Reader was unsure', totals_present: 'Total unreadable',
  supplier_vat_id: 'Supplier VAT ID not valid', buyer_vat_id: 'Buyer VAT ID not valid', supplier_identifiable: 'Supplier unknown',
  currency_single: 'Mixed currencies', gross_matches_stated_total: 'Amount to pay differs', credit_note_sign: 'Credit note sign wrong',
  vat_buckets_sum: 'VAT breakdown does not add up', approval_required: 'Approval mode is on',
};
const reasonWords = (r) => (r.reasons.length ? REASON[r.reasons[0]] || r.reasons[0] : '');

const S = { data: null, filter: 'all', search: '', saving: false };

// ------------------------------------------------------------------ load
async function load() {
  try {
    S.data = await api.state();
    render();
  } catch (e) {
    $('main').innerHTML = `<section class="panel"><div class="empty">Could not load the dashboard: ${esc(e.message)}</div></section>`;
  }
}

function render() {
  renderBar(); renderPipe(); renderQueue(); renderLog(); renderFilters(); renderLedger();
  if (!document.activeElement || !document.activeElement.closest('.config')) { renderIntegrations(); renderSettings(); }
}

function renderBar() {
  const m = $('mode');
  const live = S.data.mode === 'live';
  m.textContent = !api.live ? 'Recorded demo' : live ? 'Live: documents are read by OpenAI' : 'Demo mode: sample invoices';
  m.classList.toggle('live', live && api.live);
  $('export').href = api.exportHref;
  if (!api.exportHref) { $('export').setAttribute('aria-disabled', 'true'); $('export').removeAttribute('href'); }
}

// ------------------------------------------------------------------ the pipeline strip
function renderPipe() {
  const s = S.data.summary;
  const outs = [
    ['posted', s.posted, 'Posted automatically', `${eur(sumOf('posted'))}`],
    ['review', s.review, 'Waiting for review', `${eur(s.waiting_cents)} held`],
    ['approved', s.approved, 'Approved by a person', `${eur(sumOf('approved'))}`],
    ['rejected', s.rejected, 'Rejected by a person', s.rejected ? eur(sumOf('rejected')) : 'none yet'],
    ['duplicate', s.duplicate, 'Caught as duplicates', `${eur(sumOf('duplicate'))} not paid twice`],
  ];
  $('pipe').innerHTML = `
    <div class="pipe-in"><span class="big num">${s.received}</span><p>invoices received and checked, every one with plain arithmetic in whole cents</p></div>
    <div class="outs">
      ${outs.map(([k, n, l, m]) => `<button type="button" class="out ${k}" data-f="${k}" aria-pressed="${S.filter === k}"><span class="n num">${n}</span><span class="l">${l}</span><span class="m num">${m}</span></button>`).join('')}
      <div class="share" aria-hidden="true">${outs.map(([k]) => `<i class="${k}" data-k="${k}"></i>`).join('')}</div>
      <p class="pipe-note">Select a result to show only those invoices below.</p>
    </div>`;
  $('pipe').querySelectorAll('.share i').forEach((i) => { i.style.flexGrow = String(s[i.dataset.k] || 0); });
  $('pipe').querySelectorAll('.out').forEach((b) => b.addEventListener('click', () => {
    setFilter(S.filter === b.dataset.f ? 'all' : b.dataset.f);
    $('led-h').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
}
const sumOf = (st) => S.data.invoices.filter((r) => r.status === st).reduce((a, r) => a + (r.invoice.gross_total || 0), 0);

// ------------------------------------------------------------------ review queue
function renderQueue() {
  const q = S.data.invoices.filter((r) => r.status === 'review');
  $('q-sub').textContent = q.length ? `${q.length} need a decision, oldest at the bottom` : '';
  $('queue').innerHTML = q.length ? q.map((r) => `
    <li>
      <div class="who"><b>${esc(r.invoice.supplier_name || 'Unknown supplier')}</b><span>${esc(r.invoice.invoice_number || 'no number')}</span></div>
      <div class="amt num">${eur(r.invoice.gross_total)}</div>
      <p class="msg">${esc(r.messages[0] || '')}${r.messages.length > 1 ? ` <span class="why">${r.messages.length - 1} more</span>` : ''}</p>
      <div class="codes">${r.reasons.map((c) => `<span class="why">${esc(c)}</span>`).join('')}</div>
      <div class="act">
        <button class="btn small quiet" data-open="${r.id}" type="button">Open</button>
        <button class="btn small danger" data-act="reject" data-id="${r.id}" type="button">Reject</button>
        <button class="btn small ink" data-act="approve" data-id="${r.id}" type="button">Approve</button>
      </div>
    </li>`).join('') : '<li class="empty">Nothing waiting. Every invoice has been posted or decided.</li>';
  $('queue').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openDetail(b.dataset.open)));
  $('queue').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => decide(b.dataset.id, b.dataset.act, '', b)));
}

async function decide(id, action, note, btn) {
  if (btn) btn.disabled = true;
  try {
    const { record } = await api.review(id, action, note);
    toast(`${action === 'approve' ? 'Approved' : 'Rejected'} ${record.invoice.supplier_name || ''} ${record.invoice.invoice_number || ''}`);
    $('detail').open && $('detail').close();
    await load();
  } catch (e) { toast(e.message); if (btn) btn.disabled = false; }
}

// ------------------------------------------------------------------ activity
function renderLog() {
  const ev = S.data.events.slice(0, 60);
  $('log').innerHTML = ev.map((e) => `<li><time datetime="${e.at}">${hhmm(e.at)}</time><span class="t-${e.type}">${esc(e.message)}</span></li>`).join('')
    || '<li class="empty">No activity yet.</li>';
}

// ------------------------------------------------------------------ ledger
function renderFilters() {
  const s = S.data.summary;
  const list = [['all', 'All', s.received], ['posted', 'Posted', s.posted], ['review', 'To review', s.review],
    ['approved', 'Approved', s.approved], ['rejected', 'Rejected', s.rejected], ['duplicate', 'Duplicates', s.duplicate]];
  $('filters').innerHTML = list.map(([k, l, n]) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${S.filter === k}">${l} <span class="num">${n}</span></button>`).join('');
  $('filters').querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => setFilter(b.dataset.f)));
}
function setFilter(f) { S.filter = f; renderPipe(); renderFilters(); renderLedger(); }

function renderLedger() {
  const q = S.search.trim().toLowerCase();
  const rows = S.data.invoices.filter((r) => (S.filter === 'all' || r.status === S.filter)
    && (!q || `${r.invoice.supplier_name} ${r.invoice.invoice_number}`.toLowerCase().includes(q)));
  $('ledger').innerHTML = rows.length ? rows.map((r) => `
    <tr tabindex="0" data-id="${r.id}">
      <td>${esc(r.invoice.supplier_name || 'Unknown supplier')}<span class="sub">${esc(r.source === 'sample' ? `Sample ${r.sample_id}` : r.file_name || r.source)}</span></td>
      <td>${esc(r.invoice.invoice_number || '–')}</td>
      <td class="num">${day(r.invoice.invoice_date)}</td>
      <td class="r num">${eur(r.invoice.gross_total)}</td>
      <td><span class="tag ${r.status}">${WORDS[r.status]}</span></td>
      <td>${esc(reasonWords(r))}</td>
    </tr>`).join('') : `<tr><td colspan="6" class="empty">No invoices match.</td></tr>`;
  $('ledger').querySelectorAll('tr[data-id]').forEach((tr) => {
    tr.addEventListener('click', () => openDetail(tr.dataset.id));
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(tr.dataset.id); } });
  });
}
$('search').addEventListener('input', (e) => { S.search = e.target.value; renderLedger(); });

// ------------------------------------------------------------------ invoice detail
function openDetail(id) {
  const r = S.data.invoices.find((x) => x.id === id);
  if (!r) return;
  const i = r.invoice;
  const lines = (i.lines || []).map((l) => `<tr><td>${esc(l.description)}</td><td class="r num">${l.quantity ?? ''}${l.quantity != null ? ' ×' : ''} ${eur(l.unit_price)}</td><td class="r num">${eur(l.amount)}</td></tr>`).join('');
  const vat = (i.vat_breakdown || []).map((b) => `<tr><td>VAT ${b.rate} %</td><td></td><td class="r num">${eur(b.vat)}</td></tr>`).join('');
  const findings = r.messages.length
    ? r.messages.map((m, k) => `<li class="${r.status === 'duplicate' ? 'dup' : ''}"><span>${esc(m)}</span><code>${esc(r.reasons[k] || '')}</code></li>`).join('')
    : '<li class="ok"><span>Every check passed.</span></li>';
  const decided = r.review ? `<p>${r.review.action === 'approve' ? 'Approved' : 'Rejected'} at ${hhmm(r.review.at)}${r.review.note ? `: ${esc(r.review.note)}` : ''}</p>` : '';
  const dlg = $('detail');
  dlg.innerHTML = `
    <div class="dlg-head"><h2 id="d-title">${esc(i.supplier_name || 'Unknown supplier')}</h2><span class="tag ${r.status}">${WORDS[r.status]}</span>
      <button class="btn quiet right" type="button" data-close>Close</button></div>
    <div class="dlg-body">
      <div class="doc">
        <div class="top"><div><b>${esc((i.document_type || 'invoice').replace(/_/g, ' '))}</b><br><span class="secret">${esc(i.supplier_vat_id || 'no VAT ID')}</span></div>
          <div>No. <b>${esc(i.invoice_number || '–')}</b><br><span class="secret">${day(i.invoice_date)}</span></div></div>
        <table>${lines}<tr class="tot"><td>Net</td><td></td><td class="r num">${eur(i.net_total)}</td></tr>${vat}
          <tr class="grand"><td>Total</td><td></td><td class="r num">${eur(i.gross_total)}</td></tr></table>
        ${i.iban ? `<p class="notes">IBAN ${esc(i.iban)}</p>` : ''}${i.notes ? `<p class="notes">${esc(i.notes)}</p>` : ''}
      </div>
      <div><h3>What the checks found</h3><ul class="findings">${findings}</ul></div>
      ${r.status === 'review' ? `<div class="decide"><label for="note"><b>Your decision</b> <span class="secret">optional note, kept with the invoice</span></label>
        <textarea id="note" maxlength="500" placeholder="For example: phoned the supplier, the new account is right"></textarea>
        <div class="btns"><button class="btn ink" data-d="approve" type="button">Approve and post</button><button class="btn danger" data-d="reject" type="button">Reject</button></div></div>` : decided}
    </div>`;
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => decide(r.id, b.dataset.d, dlg.querySelector('#note').value, b)));
  dlg.showModal();
}
for (const d of ['detail', 'upload']) $(d).addEventListener('click', (e) => { if (e.target === $(d)) $(d).close(); });

// ------------------------------------------------------------------ integrations
function renderIntegrations() {
  const f = $('p-int');
  const cfg = S.data.integration_config;
  const field = (id, label, value, opts = {}) => `<div class="field"><label for="${id}">${label}</label>
    <input id="${id}" name="${id}" value="${esc(value ?? '')}" ${opts.type ? `type="${opts.type}"` : ''} ${opts.ph ? `placeholder="${esc(opts.ph)}"` : ''} autocomplete="off">
    ${opts.hint ? `<span class="hint">${opts.hint}</span>` : ''}<span class="err" data-err="${id}"></span></div>`;
  const sel = (id, label, value, options) => `<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${id}">
    ${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="err" data-err="${id}"></span></div>`;
  const body = {
    email: () => `${sel('email.mode', 'How invoices arrive', cfg.email.mode, [['forward', 'Suppliers send to a forwarding address'], ['imap', 'Read a mailbox (IMAP)']])}
      ${cfg.email.mode === 'imap'
        ? `<div class="row2">${field('email.imap_host', 'Mail server', cfg.email.imap_host, { ph: 'imap.example.de' })}${field('email.imap_folder', 'Folder', cfg.email.imap_folder)}</div>${field('email.imap_user', 'User', cfg.email.imap_user)}`
        : field('email.forward_address', 'Forwarding address', cfg.email.forward_address, { ph: 'rechnungen@yourcompany.de', type: 'email' })}`,
    openai: () => field('openai.model', 'Model', cfg.openai.model, { hint: 'Reads documents only. It is never asked whether the numbers are right.' }),
    accounting: () => `<div class="row2">${sel('accounting.target', 'Send accepted invoices to', cfg.accounting.target, [['csv', 'CSV export'], ['datev', 'DATEV'], ['lexoffice', 'lexoffice'], ['sevdesk', 'sevdesk']])}
      ${field('accounting.export_time', 'Daily export at', cfg.accounting.export_time, { type: 'time' })}</div>`,
    slack: () => `<label class="switch"><input type="checkbox" name="slack.notify_on_review" ${cfg.slack.notify_on_review ? 'checked' : ''}><span>Tell Slack when an invoice needs a look<small>Only the supplier, number and reason are sent, never the file.</small></span></label>
      ${field('slack.channel', 'Channel', cfg.slack.channel, { ph: '#invoices', hint: 'For your reference; the webhook decides where messages land.' })}`,
  };
  f.innerHTML = S.data.integrations.map((it) => `
    <div class="group">
      <div class="group-head"><h3>${esc(it.name)}</h3><span class="tag ${it.status}">${WORDS[it.status]}</span></div>
      <p>${esc(it.note)}</p>
      ${body[it.id]()}
      ${it.secrets.length ? `<p class="secret">${it.secrets.map((s) => `<code>${s.name}</code> ${s.set ? 'is set' : 'is not set'}`).join(', ')} in <code>.env</code></p>` : ''}
      <div><button class="btn small" type="button" data-test="${it.id}" ${api.live ? '' : 'disabled'}>Test</button> <span class="result" data-res="${it.id}"></span></div>
    </div>`).join('') + `<div class="save"><button class="btn primary" type="submit">Save integrations</button><p id="int-msg">${api.live ? 'Secrets stay in .env and are never shown here.' : 'Recorded demo: changes last for this visit only.'}</p></div>`;
  f.querySelector('[name="email.mode"]').addEventListener('change', (e) => { S.data.integration_config.email.mode = e.target.value; renderIntegrations(); });
  f.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', async () => {
    const out = f.querySelector(`[data-res="${b.dataset.test}"]`);
    b.disabled = true; out.className = 'result'; out.textContent = 'Testing';
    try { const r = await api.testIntegration(b.dataset.test); out.className = `result ${r.ok ? 'ok' : 'bad'}`; out.textContent = r.message; }
    catch (e) { out.className = 'result bad'; out.textContent = e.message; }
    b.disabled = false;
  }));
}
$('p-int').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const v = (n) => f.querySelector(`[name="${n}"]`);
  const cfg = structuredClone(S.data.integration_config);
  for (const el of f.querySelectorAll('[name]')) {
    const [g, k] = el.name.split('.');
    cfg[g][k] = el.type === 'checkbox' ? el.checked : el.value.trim();
  }
  await save(f, () => api.saveIntegrations(cfg), 'Integrations saved', (out) => { S.data.integrations = out.integrations; S.data.integration_config = cfg; });
  void v;
});

// ------------------------------------------------------------------ settings
function renderSettings() {
  const s = S.data.settings;
  const n = (id, label, value, hint, attrs = '') => `<div class="field"><label for="s-${id}">${label}</label>
    <input id="s-${id}" name="${id}" value="${esc(value)}" inputmode="decimal" ${attrs}><span class="hint">${hint}</span><span class="err" data-err="${id}"></span></div>`;
  const rates = Object.entries(s.vat_rates);
  $('p-set').innerHTML = `
    <div class="group"><div class="group-head"><h3>Arithmetic</h3></div>
      <div class="row2">${n('line_tolerance_cents', 'Per line, in cents', s.line_tolerance_cents, 'Suppliers round each line.')}
      ${n('total_tolerance_cents', 'On totals, in cents', s.total_tolerance_cents, 'Above this, a person looks.')}</div>
      ${n('confidence_floor', 'Lowest reader confidence', s.confidence_floor, 'Any field read with less goes to review. Between 0.5 and 0.99.')}
    </div>
    <div class="group"><div class="group-head"><h3>Dates and duplicates</h3></div>
      <div class="row2">${n('max_age_months', 'Oldest invoice, months', s.max_age_months, 'Older ones go to review.')}
      ${n('dedupe_window_days', 'Duplicate window, days', s.dedupe_window_days, 'For invoices with no number.')}</div>
    </div>
    <div class="group"><div class="group-head"><h3>Country and VAT</h3></div>
      <div class="row2">${n('country', 'Your country', s.country, 'Two letters, like DE.', 'inputmode="text" maxlength="2"')}
      ${n('currency', 'Currency', s.currency, 'Three letters, like EUR.', 'inputmode="text" maxlength="3"')}</div>
      ${rates.map(([cc, list]) => n(`vat_rates.${cc}`, `VAT rates allowed in ${cc}`, list.join(', '), 'Percent, separated by commas.', 'inputmode="text"')).join('')}
    </div>
    <div class="group"><div class="group-head"><h3>Approval</h3></div>
      <label class="switch"><input type="checkbox" name="require_approval_for_all" ${s.require_approval_for_all ? 'checked' : ''}><span>A person approves every invoice<small>Even when every check passes. Useful for the first weeks.</small></span></label>
    </div>
    <div class="save"><button class="btn primary" type="submit">Save settings</button>
      <p id="set-msg">${api.live ? 'They apply to the next invoice. Reset the demo to rerun the samples with them.' : 'Recorded demo: in the running app these change the next decision.'}</p></div>`;
}
$('p-set').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const next = { ...S.data.settings, vat_rates: { ...S.data.settings.vat_rates } };
  for (const el of f.querySelectorAll('[name]')) {
    if (el.type === 'checkbox') next[el.name] = el.checked;
    else if (el.name.startsWith('vat_rates.')) next.vat_rates[el.name.slice(10)] = el.value;
    else next[el.name] = el.value.trim();
  }
  await save(f, () => api.saveSettings(next), 'Settings saved', (out) => { S.data.settings = out.settings; });
});

async function save(form, fn, ok, after) {
  form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    const out = await fn();
    after(out);
    toast(ok);
    if (form.id === 'p-int') renderIntegrations(); else renderSettings();
  } catch (e) {
    for (const fe of e.fields || []) {
      const key = fe.field.startsWith('vat_rates') && !fe.field.includes('.') ? `vat_rates.${S.data.settings.country}` : fe.field;
      const slot = form.querySelector(`[data-err="${CSS.escape(key)}"]`);
      const input = form.querySelector(`[name="${CSS.escape(key)}"]`);
      if (slot) slot.textContent = `This ${fe.message}.`;
      if (input) input.setAttribute('aria-invalid', 'true');
    }
    const first = form.querySelector('[aria-invalid=true]');
    if (first) first.focus();
    toast(e.fields?.length ? 'Some fields need fixing' : e.message);
  } finally { btn.disabled = false; }
}

// tabs, with arrow keys
const tabs = [$('tab-int'), $('tab-set')];
function showTab(t) {
  tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !on; });
  t.focus();
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => showTab(t));
  t.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); showTab(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]); }
  });
});

// ------------------------------------------------------------------ add invoice
const EXAMPLE = {
  document_type: 'invoice', country: 'DE', currency: 'EUR', supplier_name: 'Werkzeug Lang GmbH', supplier_vat_id: 'DE136695976', buyer_vat_id: null,
  invoice_number: 'WL-2026-1104', invoice_date: '24.11.2026',
  lines: [{ description: 'Akkuschrauber 18V', quantity: '2', unit_price: '129,00 €', amount: '258,00 €' }],
  vat_breakdown: [{ rate: '19 %', net: '258,00 €', vat: '49,02 €' }], net_total: '258,00 €', vat_total: '49,02 €', gross_total: '307,02 €',
  iban: null, reverse_charge_note: null, notes: null,
  confidence: { supplier_name: 0.98, invoice_number: 0.97, invoice_date: 0.96, net_total: 0.97, vat_total: 0.97, gross_total: 0.99 },
};
function openUpload() {
  const dlg = $('upload');
  const canRead = api.live && S.data.mode === 'live';
  dlg.innerHTML = `
    <div class="dlg-head"><h2 id="u-title">Add an invoice</h2><button class="btn quiet right" type="button" data-close>Close</button></div>
    <div class="dlg-body">
      ${!api.live ? '<p>This is the recorded demo. In the running app you can drop a PDF or a photo here, or paste what the reader returned.</p>' : `
      <div class="upload-tabs" role="tablist"><button class="chip" type="button" data-u="file" aria-pressed="true">A PDF or photo</button><button class="chip" type="button" data-u="json" aria-pressed="false">Paste the reader's JSON</button></div>
      <div data-pane="file">
        <label class="drop" id="drop">${canRead ? '<b>Drop a PDF, photo or text file</b><span>or choose one</span>' : '<b>Reading documents needs OPENAI_API_KEY</b><span>Set it in .env and restart. Until then, paste the reader\'s JSON instead.</span>'}
          <input type="file" id="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" ${canRead ? '' : 'disabled'} class="sr"></label>
      </div>
      <div data-pane="json" hidden>
        <label for="paste" class="secret">The reader returns amounts as printed text. The same checks run on it as on a real document.</label>
        <textarea class="paste" id="paste" spellcheck="false"></textarea>
        <div class="btns"><button class="btn small" type="button" id="example">Use an example</button><button class="btn primary" type="button" id="send">Check this invoice</button></div>
      </div>
      <p class="result" id="u-res" role="status"></p>`}
    </div>`;
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  if (api.live) {
    dlg.querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => {
      dlg.querySelectorAll('[data-u]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      dlg.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.u; });
    }));
    dlg.querySelector('#example').addEventListener('click', () => { dlg.querySelector('#paste').value = JSON.stringify(EXAMPLE, null, 2); });
    dlg.querySelector('#send').addEventListener('click', () => send({ kind: 'json', name: 'pasted.json', data: dlg.querySelector('#paste').value }));
    const drop = dlg.querySelector('#drop'), file = dlg.querySelector('#file');
    if (canRead) {
      file.addEventListener('change', () => file.files[0] && sendFile(file.files[0]));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) sendFile(e.dataTransfer.files[0]); });
    }
  }
  dlg.showModal();
}
async function sendFile(f) {
  if (f.size > 15e6) return status('That file is over 15 MB.', false);
  const kind = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name) ? 'pdf' : /^image\//.test(f.type) ? 'image' : 'text';
  const data = kind === 'text' ? await f.text() : await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(f); });
  send({ kind, name: f.name, data, mime: f.type });
}
async function send(payload) {
  status(payload.kind === 'json' ? 'Checking' : 'Reading the document, then checking', null);
  try {
    const { record } = await api.upload(payload);
    $('upload').close();
    await load();
    toast(`${WORDS[record.status]}: ${record.invoice.supplier_name || 'invoice'} ${record.invoice.invoice_number || ''}`);
    openDetail(record.id);
  } catch (e) { status(e.message, false); }
}
function status(msg, ok) { const el = $('u-res'); if (el) { el.className = `result ${ok === false ? 'bad' : ''}`; el.textContent = msg; } }

$('add').addEventListener('click', openUpload);
$('reset').addEventListener('click', async () => {
  if (!confirm(api.live ? 'Clear every invoice and run the 19 samples again with the current settings?' : 'Put the recorded demo back to how it started?')) return;
  try { await api.reset(); await load(); toast('Demo reset'); } catch (e) { toast(e.message); }
});

let tt;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2800); }

load();
