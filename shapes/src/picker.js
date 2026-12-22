// The robot picker: every ready-built robot and your own, as cards. It only draws and reports what was chosen: one robot, or a team for a match.
import { roster, KINDS } from './roster.js';
import { massOf } from './parts.js';
import { liveryOf } from './livery.js';
import { TEAM, unfit } from './match.js';
import { names } from './pieces.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CSS = `#picker{position:fixed;inset:0;z-index:7;background:#0e0f11e6;display:flex;justify-content:center;padding:10px}#picker[hidden]{display:none}
#picker section{background:var(--p);border-radius:12px;width:min(900px,100%);display:flex;flex-direction:column;overflow:hidden}
#picker header{display:flex;gap:8px;align-items:center;padding:10px 12px}#picker h1{font-size:22px;margin:0;flex:1}
#picker .tabs{display:flex;gap:6px;overflow-x:auto;padding:0 12px 8px;flex:none;scrollbar-width:none}#picker .tabs button{white-space:nowrap;flex:none}
#picker .cards{flex:1;overflow-y:auto;padding:0 12px 12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px;align-content:start;grid-auto-rows:max-content}
#picker .card{align-self:stretch;justify-content:flex-start;display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 4px 8px;text-align:center;line-height:1.2;position:relative}#picker .card img{width:108px;height:108px}#picker .card b{font-size:16px}#picker .card small{color:var(--dim);font-size:13px}
#picker .card em{position:absolute;top:5px;left:5px;font:700 11px/1 inherit;background:#8a55c8;color:#fff;border-radius:4px;padding:3px 5px}#picker footer{border-top:1px solid var(--l);padding:10px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}#picker .card.on::after{content:attr(data-n);position:absolute;top:5px;right:5px;min-width:22px;border-radius:11px;background:var(--y);color:#16140c;font-weight:700;line-height:22px}#picker .card.on:not([data-n])::after{display:none}#picker .card.locked img{filter:grayscale(1);opacity:.45}#picker .card.locked small{color:#e9c65a}#picker .why{color:#ffb4a3}#picker footer[hidden]{display:none}#picker footer p{flex:1 1 220px;font-size:14px}#picker footer button{min-height:44px;flex:0 1 auto}`;

// bag: the player's pieces, see collection() in pieces.js; a team may only bring what they have
// picture: (items, key, livery) => image url. on: { drive(robot), copy(robot), open(index), foe(id), team(robots) }
export function picker({ picture, dummyPicture, mine, bag, on }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const el = document.createElement('div'); el.id = 'picker'; el.hidden = true;
  el.innerHTML = '<section role="dialog" aria-modal="true" aria-label="Robots"><header><h1></h1><button data-shut="1">Close</button></header><div class="tabs"></div><div class="cards"></div><footer hidden></footer></section>';
  document.body.append(el);
  const $ = (s) => el.querySelector(s), made = new Map(), build = (q) => { if (!made.has(q.id)) { const r = q.build(); made.set(q.id, { r, kg: massOf(r) }); } return made.get(q.id); };
  let mode = 'drive', tab = 'All', chosen = null, back = null, team = [], open = false; // open: every piece may be used, for a practice match
  const lock = (r) => (mode === 'team' && !open ? bag.lacks(r) : []);
  const isOn = (id) => (mode === 'team' ? team.includes(id) : chosen === id), find = (id) => { const q = roster.find((x) => x.id === id); return q ? build(q).r : mine().find((x) => x.id === id); };
  const card = (id, name, sub, img, badge = '', need = []) => `<button class="card${need.length ? ' locked' : ''}${isOn(id) ? ' on' : ''}"${mode === 'team' && isOn(id) ? ` data-n="${team.indexOf(id) + 1}"` : ''} data-id="${esc(id)}">${badge}<img src="${img}" alt="" draggable="false"><b>${esc(name)}</b><small>${need.length ? `Needs ${esc(names(need))}` : esc(sub)}</small></button>`;
  const stockCard = (q) => { const { r, kg } = build(q); return card(q.id, q.name, `${q.kind}, ${kg.toFixed(0)} kg`, picture(r.items, `r:${q.id}`, liveryOf(r)), q.silly ? '<em>SILLY</em>' : '', lock(r)); };
  const mineCard = (r) => card(r.id, r.name, `${massOf(r).toFixed(0)} kg`, picture(r.items, `m:${JSON.stringify([r.items, liveryOf(r)])}`, liveryOf(r)), '', lock(r));
  function cards() {
    const tabs = ['All', 'My robots', ...KINDS];
    $('.tabs').innerHTML = tabs.map((t) => `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('');
    const stock = roster.filter((q) => tab === 'All' || q.kind === tab).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).map(stockCard), shutOut = (c) => c.startsWith('<button class="card locked'); // what you cannot bring yet goes last
    const own = tab === 'All' || tab === 'My robots' ? mine().map(mineCard) : [];
    const dummy = mode === 'foe' && tab === 'All' ? [`<button class="card" data-id="dummy"><img src="${dummyPicture()}" alt="" draggable="false"><b>Crash dummy</b><small>No weapon, good for practice</small></button>`] : [];
    $('.cards').innerHTML = [...dummy, ...(tab === 'My robots' ? own : mode === 'team' ? [...stock.filter((c) => !shutOut(c)), ...own.filter((c) => !shutOut(c)), ...[...stock, ...own].filter(shutOut)] : [...stock, ...own])].join('');
  }
  function teamFoot(why = '') {
    const last = roster.find((x) => x.id === chosen), left = TEAM - team.length; $('footer').hidden = false;
    $('footer').innerHTML = `<p>${why ? `<span class="why" role="alert">${esc(why)}</span>` : last ? `<b>${esc(last.name)}</b>. ${esc(last.good)} <span class="dim">${esc(last.bad)}</span>` : left ? `Pick ${left} ${left === 1 ? 'robot' : 'robots'}${left < TEAM ? ' more' : ''}. Different weapons give you more answers.` : ''}</p><button data-do="team" class="primary"${left ? ' disabled' : ''}>${left ? `${team.length} of ${TEAM}` : 'Use this team'}</button>`;
  }
  function join(id) { // a second click takes the robot out again
    let why = ''; if (team.includes(id)) { team = team.filter((x) => x !== id); chosen = null; } else if (team.length >= TEAM) why = `A team is ${TEAM} robots. Click one of yours to take it out first.`; else { const r = find(id), need = lock(r); why = unfit(r) || (need.length ? `${bag.why(r)}.` : ''); if (!why) { team.push(id); chosen = id; } }
    for (const c of el.querySelectorAll('.card')) { const n = team.indexOf(c.dataset.id); c.classList.toggle('on', n >= 0); if (n >= 0) c.dataset.n = n + 1; else delete c.dataset.n; } teamFoot(why);
  }
  function foot() {
    if (mode === 'team') { teamFoot(); return; }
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
      if (mode === 'team') { join(d.id); return; }
      chosen = d.id; for (const c of el.querySelectorAll('.card')) c.classList.toggle('on', c.dataset.id === chosen); foot(); return;
    }
    if (d.do === 'team') { const list = team.map(find); shut(); on.team(list); return; }
    if (d.do) { const q = roster.find((x) => x.id === chosen), r = q ? q.build() : mine().find((x) => x.id === chosen); shut(); on[d.do](r); }
  });
  return {
    get open() { return !el.hidden; }, shut,
    // as: 'drive', 'foe' or 'team'. picked: an id, or the ids of the team so far
    show(as, picked = null, all = false) { open = all; back = document.activeElement; mode = as; team = as === 'team' ? (picked || []).filter(find) : []; chosen = as === 'team' ? null : picked; tab = 'All'; $('h1').textContent = as === 'foe' ? 'Who do you fight?' : as === 'team' ? `Pick your ${TEAM} robots` : 'Robots'; el.hidden = false; cards(); foot(); $('.cards').scrollTop = 0; $('[data-shut]').focus(); },
  };
}
