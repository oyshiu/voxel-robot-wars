// The robot picker: every ready-built robot and your own, as cards. It only draws and reports what was chosen.
import { roster, WAITING, KINDS } from './roster.js';
import { massOf } from './parts.js';
import { liveryOf } from './livery.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CSS = `#picker{position:fixed;inset:0;z-index:7;background:#0e0f11e6;display:flex;justify-content:center;padding:10px}#picker[hidden]{display:none}
#picker section{background:var(--p);border-radius:12px;width:min(900px,100%);display:flex;flex-direction:column;overflow:hidden}
#picker header{display:flex;gap:8px;align-items:center;padding:10px 12px}#picker h1{font-size:22px;margin:0;flex:1}
#picker .tabs{display:flex;gap:6px;overflow-x:auto;padding:0 12px 8px;flex:none;scrollbar-width:none}#picker .tabs button{white-space:nowrap;flex:none}
#picker .cards{flex:1;overflow-y:auto;padding:0 12px 12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px;align-content:start;grid-auto-rows:max-content}
#picker .card{align-self:stretch;justify-content:flex-start;display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 4px 8px;text-align:center;line-height:1.2;position:relative}#picker .card img{width:108px;height:108px}#picker .card b{font-size:16px}#picker .card small{color:var(--dim);font-size:13px}
#picker .card em{position:absolute;top:5px;left:5px;font:700 11px/1 inherit;background:#8a55c8;color:#fff;border-radius:4px;padding:3px 5px}#picker .card:disabled{justify-content:center;min-height:120px}#picker .card:disabled i{font-size:30px;font-style:normal}
#picker footer{border-top:1px solid var(--l);padding:10px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}#picker footer[hidden]{display:none}#picker footer p{flex:1 1 220px;font-size:14px}#picker footer button{min-height:44px;flex:0 1 auto}`;

// picture: (items, key, livery) => image url. on: { drive(robot), copy(robot), open(index), foe(id) }
export function picker({ picture, mine, on }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const el = document.createElement('div'); el.id = 'picker'; el.hidden = true;
  el.innerHTML = '<section role="dialog" aria-modal="true" aria-label="Robots"><header><h1></h1><button data-shut="1">Close</button></header><div class="tabs"></div><div class="cards"></div><footer hidden></footer></section>';
  document.body.append(el);
  const $ = (s) => el.querySelector(s), made = new Map(), build = (q) => { if (!made.has(q.id)) { const r = q.build(); made.set(q.id, { r, kg: massOf(r) }); } return made.get(q.id); };
  let mode = 'drive', tab = 'All', chosen = null, back = null;
  const card = (id, name, sub, img, badge = '') => `<button class="card${chosen === id ? ' on' : ''}" data-id="${esc(id)}">${badge}<img src="${img}" alt="" draggable="false"><b>${esc(name)}</b><small>${esc(sub)}</small></button>`;
  const stockCard = (q) => { const { r, kg } = build(q); return card(q.id, q.name, `${q.kind}, ${kg.toFixed(0)} kg`, picture(r.items, `r:${q.id}`, liveryOf(r)), q.silly ? '<em>SILLY</em>' : ''); };
  const mineCard = (r) => card(r.id, r.name, `${massOf(r).toFixed(0)} kg`, picture(r.items, `m:${JSON.stringify([r.items, liveryOf(r)])}`, liveryOf(r)));
  function cards() {
    const kinds = KINDS.filter((k) => roster.some((q) => q.kind === k) || WAITING.some((w) => w[1] === k)), tabs = ['All', 'My robots', ...kinds];
    $('.tabs').innerHTML = tabs.map((t) => `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('');
    const stock = roster.filter((q) => tab === 'All' || q.kind === tab).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).map(stockCard);
    const own = tab === 'All' || tab === 'My robots' ? mine().map(mineCard) : [], waiting = WAITING.filter(([, k]) => tab === 'All' || k === tab).map(([n, k]) => `<button class="card" disabled><i aria-hidden="true">?</i><b>${n}</b><small>${k}, coming soon</small></button>`);
    const dummy = mode === 'foe' && tab === 'All' ? [`<button class="card" data-id="dummy"><b>Crash dummy</b><small>No weapon, good for practice</small></button>`] : [];
    $('.cards').innerHTML = [...dummy, ...(tab === 'My robots' ? own : [...stock, ...own, ...waiting])].join('');
  }
  function foot() {
    const q = roster.find((x) => x.id === chosen), r = !q && mine().find((x) => x.id === chosen), f = $('footer'); f.hidden = mode === 'foe' || (!q && !r);
    if (f.hidden) return;
    f.innerHTML = q ? `<p><b>${esc(q.name)}</b>. ${esc(q.good)} <span class="dim">${esc(q.bad)}</span></p><button data-do="drive" class="primary">Test drive</button><button data-do="copy">Edit a copy</button>` : `<p><b>${esc(r.name)}</b></p><button data-do="drive" class="primary">Test drive</button><button data-do="open">Open in the editor</button>`;
  }
  const shut = () => { el.hidden = true; back?.focus?.(); };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (e.target === el || b?.dataset.shut) { shut(); return; } if (!b) return; const d = b.dataset;
    if (d.tab) { tab = d.tab; cards(); return; }
    if (d.id) {
      if (mode === 'foe') { shut(); on.foe(d.id); return; }
      chosen = d.id; for (const c of el.querySelectorAll('.card')) c.classList.toggle('on', c.dataset.id === chosen); foot(); return;
    }
    if (d.do) { const q = roster.find((x) => x.id === chosen), r = q ? q.build() : mine().find((x) => x.id === chosen); shut(); on[d.do](r); }
  });
  return {
    get open() { return !el.hidden; }, shut,
    show(as, picked = null) { back = document.activeElement; mode = as; chosen = picked; tab = 'All'; $('h1').textContent = as === 'foe' ? 'Who do you fight?' : 'Robots'; el.hidden = false; cards(); foot(); $('.cards').scrollTop = 0; $('[data-shut]').focus(); },
  };
}
