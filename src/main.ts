import './shared/fonts';
import './shared/styles.css';
import './app.css';
import { sb, whoami, errText, type Whoami } from './shared/supabase';
import { requireSession, signOut, notice } from './shared/auth';
import { h, mount, toast, fmtDate, fmtDateTime } from './shared/ui';
import { t, lang } from './shared/i18n';
import { shell, card, field, sheet } from './shared/shell';
import { navGroups } from './shared/nav';
import { tx, type TKey } from './text';

type Contact = { name: string; role?: string; email?: string; phone?: string };
type Supplier = { id: string; code: string; name: string; name_th: string | null; reg_no: string | null; address: string | null; website: string | null; email: string | null;
  phone: string | null; categories: string[]; supplies: string | null; contacts: Contact[]; payment_terms: string | null; handles_pd: boolean; critical: boolean;
  site_access: boolean; system_access: boolean; needs_review: boolean; status: 'active' | 'on_hold' | 'blocked'; status_note: string | null; note: string | null;
  tier: string | null; review_rating: string | null; review_completed: string | null; review_valid_until: string | null; review_in_progress: boolean; review_synced_at: string | null;
  review_state: 'not_needed' | 'pending' | 'ok' | 'failed' | 'overdue'; orders_n: number; receipts_n: number; on_time_pct: number | null; created_by_name: string | null; created_at: string };
type Order = { id: string; ref: string | null; supplier_id: string; status: string; subtotal: number; issued_at: string | null; created_at: string };

const TABS = ['dashboard', 'work', 'suppliers'] as const;
type Tab = typeof TABS[number];
const FLAGS = ['handles_pd', 'critical', 'site_access', 'system_access'] as const;

const root = document.getElementById('app')!;
let me: Whoami;
/** The page in the address: Self/Team in the menu opens the overview, shown as #team (old #dashboard links still work). */
const hashKey = () => { const k = location.hash.slice(1); return k === 'team' ? 'dashboard' : k; };
let tab: Tab = (TABS as readonly string[]).includes(hashKey()) ? hashKey() as Tab : 'dashboard';
let sups: Supplier[] = [], orders: Order[] = [];
let open: Supplier | null = null;
let fq = '', fStatus = '', fReview = '', fCat = '';
let role = '';

// what the person may do here (Admin > Users Management > Roles & rights)
let rights: string[] = [];
const may = (r: string) => rights.includes(r);
const canEdit = () => may('edit');
const isAdmin = () => may('send');
const opt = (v: string, label: string, sel = false) => h('option', { value: v, selected: sel || undefined }, label);
const d = (iso: string | null | undefined) => (iso ? fmtDate(iso.slice(0, 10), lang) : '');
const sName = (s: Supplier) => (lang === 'th' && s.name_th ? s.name_th : s.name);
const kpi = (v: string | number, l: string, tone = '', go?: () => void) =>
  h(go ? 'button' : 'div', { class: `kpi ${tone}`, onclick: go }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
const stPill = (s: string) => h('span', { class: `pill ${s === 'active' ? 'grn' : s === 'on_hold' ? 'amb' : 'red'}` }, tx(('st_' + s) as TKey));
const rvPill = (s: string) => h('span', { class: `pill ${s === 'ok' ? 'grn' : s === 'pending' ? 'amb' : s === 'not_needed' ? '' : 'red'}` }, `${tx('review')}: ${tx(('rv_' + s) as TKey)}`);
const goTab = (k: Tab) => { tab = k; open = null; history.replaceState(null, '', '#' + k); render(); };
const bad = () => sups.filter((s) => ['failed', 'overdue'].includes(s.review_state));
const waiting = () => sups.filter((s) => s.review_state === 'pending');
const held = () => sups.filter((s) => s.status !== 'active');

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(errText(error), 'err'); throw error; }
  return data as T;
}

async function start() {
  await requireSession(root);
  try { me = await whoami(); } catch (e) { notice(root, tx('title'), errText(e)); return; }
  if (!me.employee) { notice(root, tx('title'), t('notLinked'), h('button', { class: 'go', onclick: signOut }, t('signOut'))); return; }
  const r = await sb.rpc('srm_my_role');
  role = (r.data as string | null) ?? '';
  rights = ((await sb.rpc('srm_my_rights')).data as string[] | null) ?? [];
  if (!role) { notice(root, tx('title'), tx('noAccess'), h('a', { class: 'go', href: '../' }, '← ' + t('appName'))); return; }
  try { await loadAll(); } catch (e) { notice(root, tx('title'), errText(e), h('a', { class: 'go', href: '../' }, '← ' + t('appName'))); return; }
  const sh = location.hash.match(/^#s-([0-9a-f-]{36})$/);
  if (sh) { open = sups.find((s) => s.id === sh[1]) ?? null; tab = 'suppliers'; }
  render();
}

async function loadAll() {
  const [s, o] = await Promise.all([
    sb.from('srm_suppliers').select('*').order('name').limit(5000),
    sb.from('pc_orders').select('id, ref, supplier_id, status, subtotal, issued_at, created_at').neq('status', 'draft').order('created_at', { ascending: false }).limit(5000),
  ]);
  if (s.error) throw s.error;
  sups = s.data as Supplier[]; orders = (o.error ? [] : o.data) as Order[];
  if (open) open = sups.find((x) => x.id === open!.id) ?? null;
}
async function refresh() { await loadAll(); render(); }

function render() {
  const view = shell({
    root, active: tab === 'dashboard' ? 'dash' : tab === 'work' ? 'work' : 'sup', brand: tx('title'),
    groups: navGroups(me, '../', { dash: { href: undefined, onclick: () => goTab('dashboard') }, work: { href: undefined, onclick: () => goTab('work'), count: (bad().length + held().length) || undefined } }),
    title: open ? `${open.code} · ${sName(open)}` : tx(tab), crumb: tx('title'), user: me.employee?.email ?? '', onLang: render, tab,
    acts: tab === 'suppliers' && !open && canEdit() ? [h('button', { class: 'btn p', onclick: () => editSupplier(null) }, '+ ' + tx('newSupplier'))] : [],
    tabs: [{ key: 'suppliers', label: tx('suppliers'), onclick: () => goTab('suppliers') }],
  });
  mount(view, open ? supplierView(open) : tab === 'dashboard' ? dashboardView() : tab === 'work' ? workView() : listView());
}

function dashboardView() {
  const act = sups.filter((s) => s.status === 'active');
  return [
    h('div', { class: 'kpis' },
      kpi(act.length, tx('kActive'), 'grn', () => { fStatus = 'active'; goTab('suppliers'); }),
      kpi(sups.filter((s) => s.needs_review).length, tx('kNeedReview'), '', () => { fReview = 'needs'; goTab('suppliers'); }),
      kpi(waiting().length, tx('kPending'), waiting().length ? 'amb' : '', () => { fReview = 'pending'; goTab('suppliers'); }),
      kpi(bad().length, tx('kFailed'), bad().length ? 'red' : '', () => { fReview = 'bad'; goTab('suppliers'); }),
      kpi(held().length, tx('kHeld'), held().length ? 'amb' : '', () => { fStatus = 'held'; goTab('suppliers'); })),
    card(tx('review'), [h('p', { class: 'mut sm' }, tx('egrcHelp')),
      isAdmin() ? h('div', { class: 'row pad0' }, h('button', { class: 'btn', onclick: async () => { const n = await rpc<number>('srm_send_all', {}); toast(tx('sendAllDone').replace('{n}', String(n))); } }, tx('sendAll')),
        h('span', { class: 'xs mut' }, tx('sendAllHelp'))) : null] as Node[]),
    !canEdit() ? h('div', { class: 'mut sm' }, tx('viewer')) : null,
  ];
}

function workView() {
  const list = (title: string, rows: Supplier[]) => card(`${title} (${rows.length})`, rows.length ? h('ul', { class: 'list' }, rows.map(supRow)) : h('div', { class: 'empty' }, tx('wNothing')), { flush: true });
  return [list(tx('wFailed'), bad()), list(tx('wHeld'), held()), list(tx('wPending'), waiting())];
}

function supRow(s: Supplier) {
  return h('li', { class: 'r', onclick: () => { open = s; history.replaceState(null, '', '#s-' + s.id); window.scrollTo(0, 0); render(); } },
    h('div', { class: 'grow' }, h('div', null, h('span', { class: 'ref' }, s.code), ' ', sName(s)),
      h('div', { class: 'xs mut' }, [s.categories.join(', '), s.supplies, s.orders_n ? `${s.orders_n} ${tx('ordersN')}` : null].filter(Boolean).join(' · '))),
    s.needs_review ? rvPill(s.review_state) : null, s.status !== 'active' ? stPill(s.status) : null);
}

function listView() {
  const cats = [...new Set(sups.flatMap((s) => s.categories))].sort();
  const q = fq.trim().toLowerCase();
  const rows = sups.filter((s) => (!q || [s.code, s.name, s.name_th, s.supplies, s.reg_no].some((v) => (v ?? '').toLowerCase().includes(q)))
    && (!fStatus || (fStatus === 'held' ? s.status !== 'active' : s.status === fStatus))
    && (!fReview || (fReview === 'needs' ? s.needs_review : fReview === 'bad' ? ['failed', 'overdue'].includes(s.review_state) : s.review_state === fReview))
    && (!fCat || s.categories.includes(fCat)));
  const search = h('input', { type: 'search', placeholder: tx('search'), value: fq }) as HTMLInputElement;
  search.addEventListener('input', () => { fq = search.value; const l = document.getElementById('suplist'); if (l) l.replaceWith(listBody()); });
  const sel = (val: string, opts: [string, string][], set: (v: string) => void) => {
    const x = h('select', null, opts.map(([v, l]) => opt(v, l, v === val))) as HTMLSelectElement;
    x.addEventListener('change', () => { set(x.value); render(); });
    return x;
  };
  const listBody = () => {
    const qq = fq.trim().toLowerCase();
    const rr = rows.filter((s) => !qq || [s.code, s.name, s.name_th, s.supplies, s.reg_no].some((v) => (v ?? '').toLowerCase().includes(qq)));
    return h('div', { id: 'suplist' }, card(`${tx('suppliers')} (${rr.length})`, rr.length ? h('ul', { class: 'list' }, rr.map(supRow)) : h('div', { class: 'empty' }, tx('none')), { flush: true }));
  };
  return [
    h('div', { class: 'filters' }, search,
      sel(fStatus, [['', tx('allStatus')], ['active', tx('st_active')], ['on_hold', tx('st_on_hold')], ['blocked', tx('st_blocked')], ['held', tx('kHeld')]], (v) => { fStatus = v; }),
      sel(fReview, [['', tx('allReview')], ['needs', tx('kNeedReview')], ['pending', tx('rv_pending')], ['ok', tx('rv_ok')], ['bad', tx('kFailed')], ['not_needed', tx('rv_not_needed')]], (v) => { fReview = v; }),
      cats.length ? sel(fCat, [['', tx('allCats')], ...cats.map((c) => [c, c] as [string, string])], (v) => { fCat = v; }) : null),
    listBody(),
  ];
}

function supplierView(s: Supplier) {
  const so = orders.filter((o) => o.supplier_id === s.id);
  const row = (l: string, v: unknown) => h('div', { class: 'fl' }, h('label', null, l), h('div', { class: 'pre' }, v ? String(v) : '—'));
  return [
    h('div', { class: 'filters' }, h('button', { class: 'btn', onclick: () => { open = null; history.replaceState(null, '', '#suppliers'); render(); } }, '← ' + tx('back')),
      canEdit() ? h('button', { class: 'btn', onclick: () => editSupplier(s) }, tx('edit')) : null,
      may('status') ? h('button', { class: 'btn', onclick: () => statusSheet(s) }, tx('setStatus')) : null),
    h('div', { class: 'row pad0' }, stPill(s.status), s.needs_review ? rvPill(s.review_state) : null, s.status_note ? h('span', { class: 'mut sm' }, s.status_note) : null),
    h('div', { class: 'grid2' },
      card(tx('suppliers'), h('div', { class: 'fg' }, row(tx('name'), s.name), row(tx('nameTh'), s.name_th), row(tx('regNo'), s.reg_no), row(tx('address'), s.address),
        row(tx('website'), s.website), row(tx('email'), s.email), row(tx('phone'), s.phone), row(tx('categories'), s.categories.join(', ')), row(tx('supplies'), s.supplies),
        row(tx('paymentTerms'), s.payment_terms), row(tx('note'), s.note), row(tx('createdBy'), [s.created_by_name, d(s.created_at)].filter(Boolean).join(' · ')))),
      h('div', null,
        card(tx('contacts'), s.contacts.length ? h('ul', { class: 'list' }, s.contacts.map((c) => h('li', null, h('div', { class: 'grow' }, h('div', null, c.name, c.role ? h('span', { class: 'mut' }, ` · ${c.role}`) : null),
          h('div', { class: 'xs mut' }, [c.email, c.phone].filter(Boolean).join(' · ')))))) : h('div', { class: 'empty' }, '—'), { flush: true }),
        card(tx('review'), [
          h('ul', { class: 'list' }, FLAGS.filter((f) => s[f]).map((f) => h('li', null, '✓ ', tx(('q_' + f) as TKey)))),
          s.needs_review ? h('div', { class: 'fg' }, row(tx('tier'), s.tier), row(tx('rating'), s.review_rating), row(tx('completed'), d(s.review_completed)), row(tx('validUntil'), d(s.review_valid_until)),
            row(tx('synced'), s.review_synced_at ? fmtDateTime(s.review_synced_at, lang) : tx('never'))) : h('div', { class: 'mut sm' }, tx('rv_not_needed')),
          s.review_in_progress ? h('div', { class: 'banner info' }, tx('inProgress')) : null,
          s.needs_review && may('refresh') ? h('div', { class: 'row pad0' }, h('button', { class: 'btn sm', onclick: async () => { await rpc('srm_refresh_reviews', {}); toast(tx('refreshAsked')); } }, tx('refresh'))) : null,
          h('div', { class: 'mut sm' }, tx('egrcHelp')),
        ] as Node[]),
        card(`${tx('orders')} (${so.length})`, so.length ? h('ul', { class: 'list' }, so.slice(0, 30).map((o) => h('li', null, h('div', { class: 'grow' }, h('span', { class: 'ref' }, o.ref ?? '—'), ' ', d(o.issued_at ?? o.created_at)),
          h('span', { class: 'mut sm' }, Number(o.subtotal).toLocaleString()), h('span', { class: 'pill' }, o.status)))) : h('div', { class: 'empty' }, tx('noOrders')),
          { flush: true, acts: s.receipts_n ? [h('span', { class: 'xs mut' }, `${s.on_time_pct ?? 0}% ${tx('onTime')} · ${s.receipts_n} ${tx('receipts')}`)] : undefined }))),
  ];
}

function editSupplier(s: Supplier | null) {
  const inp = (v: string | null | undefined, type = 'text', req = false) => h('input', { type, value: v ?? '', required: req || undefined }) as HTMLInputElement;
  const name = inp(s?.name, 'text', true), nameTh = inp(s?.name_th), reg = inp(s?.reg_no), web = inp(s?.website, 'url'), email = inp(s?.email, 'email'), phone = inp(s?.phone, 'tel');
  const cats = inp(s?.categories.join(', ')), terms = inp(s?.payment_terms);
  const addr = h('textarea', { rows: 2 }, s?.address ?? '') as HTMLTextAreaElement, supplies = h('textarea', { rows: 2 }, s?.supplies ?? '') as HTMLTextAreaElement;
  const note = h('textarea', { rows: 2 }, s?.note ?? '') as HTMLTextAreaElement;
  const flags = Object.fromEntries(FLAGS.map((f) => [f, h('input', { type: 'checkbox', checked: s?.[f] || undefined }) as HTMLInputElement]));
  const cbox = h('div', { class: 'qopts' });
  const addContact = (c?: Contact) => {
    const n = inp(c?.name), r = inp(c?.role), e = inp(c?.email, 'email'), p = inp(c?.phone, 'tel');
    n.placeholder = tx('contactName'); r.placeholder = tx('contactRole'); e.placeholder = tx('email'); p.placeholder = tx('phone');
    const line = h('div', { class: 'qopt ct' }, n, r, e, p, h('button', { type: 'button', class: 'btn sm ghost', onclick: () => line.remove() }, '×'));
    cbox.appendChild(line);
  };
  (s?.contacts ?? []).forEach(addContact);
  if (!s?.contacts.length) addContact();
  const { close } = sheet(s ? `${tx('edit')} · ${s.code}` : tx('newSupplier'), [
    h('div', { class: 'fg' }, field(tx('name'), name, { full: true }), field(tx('nameTh'), nameTh, { full: true }), field(tx('regNo'), reg, { help: tx('regNoHelp') }),
      field(tx('phone'), phone), field(tx('email'), email), field(tx('website'), web), field(tx('address'), addr, { full: true }),
      field(tx('categories'), cats, { help: tx('categoriesHelp'), full: true }), field(tx('supplies'), supplies, { full: true }), field(tx('paymentTerms'), terms), field(tx('note'), note, { full: true })),
    h('div', { class: 'dsec' }, tx('contacts')), cbox, h('button', { type: 'button', class: 'btn sm', onclick: () => addContact() }, tx('addContact')),
    h('div', { class: 'dsec' }, tx('riskQs')), h('div', { class: 'mut sm' }, tx('riskHelp')),
    ...FLAGS.map((f) => h('label', { class: 'chk' }, flags[f], ' ', tx(('q_' + f) as TKey))),
  ] as Node[], [h('button', { type: 'submit', class: 'btn p' }, tx('save'))], async () => {
    const contacts = [...cbox.querySelectorAll('.ct')].map((line) => { const [n, r, e, p] = [...line.querySelectorAll('input')].map((x) => (x as HTMLInputElement).value.trim()); return { name: n, role: r, email: e, phone: p }; })
      .filter((c) => c.name || c.email || c.phone);
    try {
      const r = await rpc<Supplier>('srm_supplier_save', { p: { id: s?.id ?? '', name: name.value, name_th: nameTh.value, reg_no: reg.value, website: web.value, email: email.value, phone: phone.value,
        address: addr.value, categories: cats.value.split(',').map((x) => x.trim()).filter(Boolean), supplies: supplies.value, payment_terms: terms.value, note: note.value, contacts,
        ...Object.fromEntries(FLAGS.map((f) => [f, flags[f].checked])) } });
      close(); toast(tx('saved')); await loadAll(); open = sups.find((x) => x.id === r.id) ?? null; render();
    } catch { /* shown */ }
  });
}

function statusSheet(s: Supplier) {
  const st = h('select', null, (['active', 'on_hold', 'blocked'] as const).map((k) => opt(k, tx(('st_' + k) as TKey), k === s.status))) as HTMLSelectElement;
  const why = h('textarea', { rows: 2 }, s.status_note ?? '') as HTMLTextAreaElement;
  const { close } = sheet(`${tx('setStatus')} · ${s.code}`, [field(tx('status'), st), field(tx('why'), why, { full: true }), h('div', { class: 'mut sm' }, tx('blockHelp'))],
    [h('button', { type: 'submit', class: 'btn p' }, tx('save'))], async () => {
      try { await rpc('srm_supplier_status', { p_id: s.id, p_status: st.value, p_note: why.value }); close(); toast(tx('saved')); await refresh(); } catch { /* shown */ }
    });
}

void start();
