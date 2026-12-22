// The screens of a match: choosing a team and an arena, picking for a round, who won. The rules are in match.js, the fights run in arena.js.
import { roster } from './roster.js';
import { massOf } from './parts.js';
import { liveryOf } from './livery.js';
import { READY } from './traps.js';
import { shelf, choices } from './maker.js';
import { pilot } from './pilot.js';
import { TEAM, ROUNDS, TIME, PLAIN_STARTS, newMatch, now, spent, turns, score, robotOf, fightSeed, judge, play, unfit } from './match.js';
import { coach, bringTeam, kindOf } from './coach.js';
import { PIECES, PRICE, LOSS, piece, opens } from './pieces.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), STORE = 'vrw-match', rest = (s) => new Promise((ok) => { setTimeout(ok, s * 1000); });
const YOU = 0, FOE = 1, READY_IN = 3, LINGER = 2.4; // sides; seconds of countdown before a round; seconds to look at the knockout
const CSS = `#match{position:fixed;inset:0;z-index:6;display:flex;overflow:auto;padding:12px;background:#0e0f11b8}#match[hidden]{display:none}
#match section{margin:auto;background:var(--p);border-radius:12px;padding:18px;display:grid;gap:14px;width:min(860px,100%)}#match h1{font-size:26px;margin:0;line-height:1.15}#match h2{font-size:16px}
#match .bar2{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;color:var(--dim)}#match .bar2 b{color:var(--ink);font-size:20px}
#match .teams{display:grid;grid-template-columns:1fr 1fr;gap:18px}#match .trio{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:7px}
#match .bot{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:1px;padding:6px 4px 8px;text-align:center;line-height:1.15;background:var(--b);border:1px solid var(--l);border-radius:8px;min-height:0}#match .bot img{width:100%;max-width:112px;aspect-ratio:1;object-fit:contain}#match .bot b{font-size:15px}#match .bot small{color:var(--dim);font-size:13px}
#match .bot.on{border-color:var(--y);background:#4a3d12}#match .foes .bot.on{border-color:#39b8ff;background:#123a52}#match .bot.done{opacity:1}#match .bot.done img{opacity:.25}#match .bot em{position:absolute;left:6px;right:6px;top:32%;font:700 13px/1.2 inherit;font-style:normal;background:#121316;border-radius:4px;padding:4px}
#match .say{min-height:42px;font-size:15px}#match .acts2{display:flex;gap:8px;flex-wrap:wrap;align-items:center}#match .acts2 button{min-height:44px}#match .acts2 .primary{min-width:150px}#match .acts2 label{display:flex;align-items:center;gap:8px;color:var(--dim)}#match .acts2 select{color:var(--ink);min-height:44px;max-width:200px}#match .sp{flex:1}
#match ol{margin:0;padding:0;list-style:none;display:grid;gap:6px}#match li{display:grid;grid-template-columns:74px 1fr auto;gap:10px;background:var(--b);border-radius:8px;padding:8px 12px}#match li span:last-child{color:var(--dim)}#match li.won{box-shadow:inset 4px 0 var(--y)}#match li.lost{box-shadow:inset 4px 0 #39b8ff}
#match .prize{background:#4a3d12;border-radius:10px;padding:12px;display:grid;gap:8px}#match .prize .trio{margin-top:0}#match .prize .bot{padding:8px 8px 10px}#match .prize .bot.on{background:#1c1e22;border-color:var(--y);outline:2px solid var(--y)}#match .prize small{color:#d9d2ba}#match .prize .bot i{font-style:normal;font-size:13px;margin-top:4px}#match .prize .acts2{justify-content:flex-end}
#match .shelf{display:grid;grid-template-columns:repeat(10,1fr);gap:6px;margin-top:7px}#match .shelf div{text-align:center;font-size:12px;line-height:1.15}#match .shelf img{display:block;width:100%;max-width:64px;margin:auto}#match .shelf .off{color:var(--dim)}#match .shelf .off img{filter:grayscale(1);opacity:.3}#match .half{display:inline-flex;gap:3px;vertical-align:middle;margin-right:7px}#match .half i{width:18px;height:9px;border-radius:3px;background:#0e0f11;box-shadow:inset 0 0 0 1px #7d7347}#match .half i.full{background:var(--y)}#match input[type=checkbox]{width:20px;height:20px;accent-color:var(--y)}
#clock{font-weight:700;font-size:18px}#clock small{font-weight:500;color:var(--dim);font-size:15px;margin-right:10px}body:not([data-match]) .bout{display:none!important}body[data-match] .free{display:none!important}
@media(max-width:700px){#match .shelf{grid-template-columns:repeat(5,1fr)}#match{padding:6px}#match section{padding:12px;gap:10px}#match .teams{grid-template-columns:1fr;gap:10px}#match h1{font-size:21px}#match .bot img{max-width:76px}#match .bot b{font-size:14px}#match li{grid-template-columns:60px 1fr}#match li span:last-child{grid-column:2}}
@media(max-height:480px){#match .bot img{max-width:58px}#match section{gap:8px;padding:10px 14px}#match .say{min-height:0}}`;

// picture: (items, key, livery) => image url. mine: () => your own robots. arena: the Arena. pickTeam(ids): opens the robot picker, which answers with team(robots)
// bag: the player's pieces, see collection() in pieces.js
// on: { enter(), fight(me, foe, bout, ground), screen(), leave(), finish(summary) => points earned, piece() }
export function matchView({ picture, mine, arena, bag, pickTeam, toast, on }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const el = document.createElement('div'); el.id = 'match'; el.hidden = true; el.innerHTML = '<section role="dialog" aria-modal="true" aria-label="Match"></section>'; document.body.append(el);
  const box = el.firstChild, $ = (s) => el.querySelector(s); let m = null, team = [], ground = 'plain', record = { played: 0, won: 0 }, quit = null, answer = null, chosen = null, clicks = {}, last = null, asking = false, clock = 0, autopilot = false, practice = false, want = null, got = null, recent = [];
  try { const o = JSON.parse(localStorage.getItem(STORE)); if (Array.isArray(o?.team)) team = o.team.filter((i) => typeof i === 'string').slice(0, TEAM); if (typeof o?.ground === 'string') ground = o.ground; practice = o?.practice === true; if (Array.isArray(o?.recent)) recent = o.recent.filter((i) => typeof i === 'string').slice(0, TEAM * 2); for (const k of ['played', 'won']) if (Number.isInteger(o?.record?.[k])) record[k] = o.record[k]; } catch { /* storage may be blocked */ }
  const keep = () => { try { localStorage.setItem(STORE, JSON.stringify({ team, ground, record, practice, recent })); } catch { /* storage may be blocked */ } };
  const find = (id) => mine().find((r) => r.id === id) || roster.find((q) => q.id === id)?.build();
  // what comes up while "Leave this match?" is open waits until that is answered
  const show = (html, does, question = false) => {
    if (!question) { last = [html, does]; if (asking) return; }
    box.innerHTML = html; clicks = does; el.hidden = false; el.scrollTop = 0; ($('.primary:not(:disabled)') || $('button:not(:disabled)'))?.focus({ preventScroll: true });
  };
  const img = (r) => picture(r.items, roster.some((q) => q.id === r.id) ? `r:${r.id}` : `m:${JSON.stringify([r.items, liveryOf(r)])}`, liveryOf(r));
  const about = (r) => `${kindOf(r) || 'No weapon'}, ${massOf(r).toFixed(0)}\u00a0kg`, text = (r) => { const q = roster.find((x) => x.id === r.id); return `<b>${esc(r.name)}</b>. ${q ? `${esc(q.good)} <span class="dim">${esc(q.bad)}</span>` : `<span class="dim">${esc(about(r))}</span>`}`; };
  const bot = (r, { tag = 'div', on = false, note = '' } = {}) => `<${tag} class="bot${on ? ' on' : ''}${note ? ' done' : ''}"${tag === 'button' ? ` data-bot="${esc(r.id)}" aria-pressed="${on}"${note ? ' disabled' : ''}` : ''}><img src="${img(r)}" alt="" draggable="false">${note ? `<em>${note}</em>` : ''}<b>${esc(r.name)}</b><small>${esc(about(r))}</small></${tag}>`;
  const place = (id) => (id === 'any' ? [null, ...READY][Math.floor(Math.random() * (READY.length + 1))] : shelf.find(id));

  // ---------- pieces ----------
  const opened = (id) => { const l = opens(id, bag.owned.filter((x) => x !== id)); return l.length ? `Opens ${esc(l.join(' and '))}` : ''; };
  const pieceImg = (p) => `<img src="${picture(p.show(), `p:${p.id}`)}" alt="" draggable="false">`;
  // the choice you have earned, or what you just took. again: draws the screen it is on once more
  function prize(does, again) {
    const took = got && `<p><b>${esc(piece(got).name)}</b> is yours. ${opened(got)}${opened(got) ? '.' : ''}</p>`; if (!bag.offer) return got ? `<div class="prize" role="status">${took}</div>` : '';
    if (!bag.offer.includes(want)) want = null; answer = (id) => { want = id; again(); }; does.keep = () => { const id = want; want = null; answer = null; bag.take(id); if (bag.owned.includes(id)) got = id; on.piece(); again(); };
    return `<div class="prize">${got ? took : ''}<h2>${bag.offer.length > 1 ? 'Pick a piece to keep' : 'The last piece is yours to take'}</h2><div class="trio">${bag.offer.map(piece).map((p) => `<button class="bot${want === p.id ? ' on' : ''}" data-bot="${p.id}" aria-pressed="${want === p.id}">${pieceImg(p)}<b>${esc(p.name)}</b><small>${esc(p.note)}</small><i>${opened(p.id)}</i></button>`).join('')}</div><div class="acts2"><button data-go="keep" class="primary"${want ? '' : ' disabled'}>${want ? `Keep ${esc(piece(want).name.toLowerCase())}` : 'Pick one'}</button></div></div>`;
  }
  const meter = () => `<span class="half" aria-hidden="true">${Array.from({ length: PRICE }, (_, n) => `<i class="${n < bag.points ? 'full' : ''}"></i>`).join('')}</span>`;
  const collection = () => `<div><h2>Your pieces: ${bag.owned.length} of ${PIECES.length}</h2>${bag.done ? '<p class="dim">You have them all.</p>' : `<p class="dim">${bag.offer ? '' : meter()}Win a match for a new piece. A lost match gives half a piece. The workshop always has everything open.${bag.gifts.length ? ' What your saved robots used was yours from the start.' : ''}</p>`}
    <div class="shelf">${PIECES.map((p) => `<div class="${bag.owned.includes(p.id) ? '' : 'off'}">${pieceImg(p)}${esc(p.name)}</div>`).join('')}</div></div>`;
  const stopper = (r) => unfit(r) || (practice ? null : bag.why(r));

  // ---------- before the match ----------
  function setup() {
    if (ground !== 'any' && ground !== 'plain' && !shelf.find(ground)) ground = 'plain'; const bots = team.map(find).filter(Boolean), does = {}, locked = !practice && bots.some((r) => !unfit(r) && bag.why(r)), why = bots.map(stopper).find(Boolean), full = bots.length === TEAM && !why; m = null; delete document.body.dataset.match;
    show(`${prize(does, setup)}<h1>${ROUNDS}-round match</h1><p>Bring three robots. One side picks, the other answers, then you swap. Round ${ROUNDS} is picked in secret. A robot that wins a round cannot fight again.</p>
      <div><h2>Your team</h2>${bots.length ? `<div class="trio">${bots.map((r) => bot(r)).join('')}</div>` : '<p class="dim">No robots picked yet.</p>'}</div>${why ? `<p class="note">${esc(why)}. ${locked ? 'Pick another one, or play a practice match.' : 'Change it in the editor or pick another one.'}</p>` : ''}
      <div class="acts2"><button data-go="team"${full ? '' : ' class="primary"'}>${bots.length ? 'Change team' : 'Pick your team'}</button><label>Arena <select id="mGround"><option value="plain"${ground === 'plain' ? ' selected' : ''}>Plain arena</option><option value="any"${ground === 'any' ? ' selected' : ''}>Surprise me</option>${choices(ground)}</select></label></div><div class="acts2"><label><input type="checkbox" id="mPractice"${practice ? ' checked' : ''}> Practice: every piece open, nothing to earn</label><span class="sp"></span><button data-go="back">Back</button><button data-go="start"${full ? ' class="primary"' : ' disabled'}>Start match</button></div>
      ${collection()}${record.played ? `<p class="dim">Matches won so far: ${record.won} of ${record.played}</p>` : ''}`, Object.assign(does, { team: () => pickTeam(bots.map((r) => r.id), practice), back: close, start: () => begin(bots) }));
    $('#mGround').onchange = (e) => { ground = e.target.value; keep(); };
    $('#mPractice').onchange = (e) => { practice = e.target.checked; keep(); setup(); $('#mPractice').focus(); };
  }
  function close() { el.hidden = true; got = null; m = null; delete document.body.dataset.match; on.leave(); }

  // ---------- during the match ----------
  const head = (v) => { const s = score(v); return `<div class="bar2"><span>Round ${v.rounds.length} of ${ROUNDS} · ${esc(v.arena?.name || 'Plain arena')}${v.practice ? ' · Practice' : ''}</span><b>You ${s[YOU]} : ${s[FOE]} Computer</b></div>`; };
  function teams(v, tag) {
    const { picks } = now(v), side = (s) => v.sides[s].robots.map((r) => bot(r, { tag: s === YOU ? tag : 'div', on: s === YOU && tag === 'button' ? chosen === r.id : picks[s] === r.id, note: spent(v, s).includes(r.id) ? 'Already won' : '' })).join('');
    return `<div class="teams"><div><h2>Your robots</h2><div class="trio">${side(YOU)}</div></div><div class="foes"><h2>Computer's robots</h2><div class="trio">${side(FOE)}</div></div></div>`;
  }
  const leaveButton = '<button data-go="leave">Leave match</button>';
  // your turn: choose a robot, then confirm it
  function choose(v) {
    chosen = null; const r = now(v), theirs = r.picks[FOE], foe = typeof theirs === 'string' && robotOf(v, FOE, theirs);
    const title = r.secret ? 'Both pick in secret' : foe ? `Computer sends in ${esc(foe.name)}. Your answer?` : 'You pick first';
    const tip = r.secret ? 'You see each other\'s robot when the round starts.' : foe ? text(foe) : 'The computer sees your robot and then answers it.';
    let does; const draw = () => { const mineNow = chosen && robotOf(v, YOU, chosen); show(`${head(v)}<h1>${title}</h1>${teams(v, 'button')}<p class="say">${mineNow ? text(mineNow) : tip}</p><div class="acts2">${leaveButton}<span class="sp"></span><button data-go="send" class="primary"${chosen ? '' : ' disabled'}>${mineNow ? `Send in ${esc(mineNow.name)}` : 'Pick a robot'}</button></div>`, does); };
    return new Promise((ok) => { answer = (id) => { chosen = id; draw(); }; does = { leave: ask, send: () => { answer = null; ok(chosen); } }; draw(); });
  }
  function waiting(v) { show(`${head(v)}<h1>${now(v).secret ? 'Computer is picking in secret…' : now(v).picks[YOU] ? 'Computer is picking its answer…' : 'Computer picks first…'}</h1>${teams(v, 'div')}<p class="say"></p><div class="acts2">${leaveButton}</div>`, { leave: ask }); }
  function ask() {
    if (!m || m.winner !== null || asking) return; asking = true; arena.slow = 0;
    show(`<h1>Leave this match?</h1><p>${m.practice ? 'It counts as a loss.' : 'It counts as a loss and earns nothing.'}</p><div class="acts2"><button data-go="stay" class="primary">Keep playing</button><button data-go="out">Leave match</button></div>`, { stay, out: () => { if (m.winner !== null) { stay(); return; } asking = false; arena.slow = 1; quit(YOU); } }, true);
  }
  function stay() { asking = false; arena.slow = 1; if (last) show(...last); else el.hidden = true; } // last is empty during a fight

  async function fight() {
    const r = now(m), [a, b] = r.picks.map((id, s) => robotOf(m, s, id)), turn = m.seed % 7;
    await new Promise((ok) => { show(`${head(m)}<h1>${esc(a.name)} against ${esc(b.name)}</h1>${teams(m, 'div')}<p class="say">${text(b)}</p><div class="acts2">${leaveButton}<span class="sp"></span><button data-go="go" class="primary">Fight</button></div>`, { leave: ask, go: ok }); });
    el.hidden = true; last = null; clock = TIME;
    const steer = (n) => (s, own, other) => pilot(s, own, other, { phase: turn + n * 1.7 }); let done; // phase: apart, or both back off at the same moments
    const over = new Promise((ok) => { done = ok; });
    on.fight(a, b, { seed: fightSeed(m), spots: PLAIN_STARTS, hold: READY_IN, drive: [autopilot ? steer(0) : null, steer(1)], step: (A, B, time) => { if (arena.over) return; clock = Math.max(0, TIME - time); const v = judge(A, B, time); if (v) { arena.over = true; if (v.how === 'points') toast(`Time is up. ${v.winner === YOU ? 'You win' : 'Computer wins'} on points.`); done(v); } } }, m.arena);
    const result = await over; await rest(LINGER); return result;
  }
  const HOW = { broke: 'core broken', counted: 'counted out', pit: 'fell into a pit', points: 'on points' };
  const list = (s) => `<ol>${s.rounds.map((r, n) => `<li class="${r.winner === YOU ? 'won' : 'lost'}"><span>Round ${n + 1}</span><span>${esc(robotOf(m, YOU, r.robots[YOU]).name)} against ${esc(robotOf(m, FOE, r.robots[FOE]).name)}</span><span>${r.winner === YOU ? 'You won' : 'You lost'}, ${HOW[r.how]}, ${Math.round(r.time)} s</span></li>`).join('')}</ol>`;
  async function begin(bots) {
    const seed = Math.floor(Math.random() * 1e9), g = place(ground); team = bots.map((r) => r.id); keep(); asking = false; want = got = null;
    m = newMatch([{ name: 'You', robots: bots }, { name: 'Computer', robots: bringTeam(Math.random, g, { recent, ...(!practice && { owned: bag.owned, guest: bag.started }) }) }], { arena: g, seed, practice }); recent = [...m.sides[FOE].robots.map((r) => r.id), ...recent].slice(0, TEAM * 2); keep(); document.body.dataset.match = '1'; on.enter();
    const gone = new Promise((ok) => { quit = ok; }), match = m;
    const out = await play(m, [{ choose }, coach(Math.random() * 1e9, () => rest(1.1))], async () => { const v = await fight(); if (m === match && m.left === null) on.screen(); return v; }, { gone, change: (x) => { if (turns(x).length && !turns(x).includes(YOU)) waiting(x); } });
    record.played++; if (out.winner === YOU) record.won++; keep(); const gain = on.finish(out); on.screen(); delete document.body.dataset.match;
    const s = out.score; if (out.left === YOU) { setup(); return; }
    const end = () => {
      const does = { shut: close, again: () => { got = null; setup(); } }, half = !gain || bag.offer || got || bag.done ? '' : `<p>${meter()}${gain === LOSS ? 'You still earned half a piece.' : ''} ${bag.points ? 'One more match and you can pick a piece.' : ''}</p>`;
      show(`<h1>${out.winner === YOU ? 'You win the match' : 'Computer wins the match'}, ${s[out.winner]} : ${s[1 - out.winner]}</h1>${prize(does, end)}${half}${list(out)}<div class="acts2"><button data-go="shut">Back to the workshop</button><span class="sp"></span><button data-go="again"${bag.offer ? '' : ' class="primary"'}>New match</button></div>`, does);
    }; end();
  }

  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.bot) answer?.(b.dataset.bot); else clicks[b.dataset.go]?.(); });
  return {
    get open() { return !el.hidden; }, get on() { return !!m && m.winner === null; }, get match() { return m; }, get clock() { return clock; }, get score() { return m ? score(m) : [0, 0]; }, ask, setup, close,
    team(robots) { team = robots.map((r) => r.id); keep(); setup(); },
    escape() { if (asking) stay(); else if (m && m.winner === null) ask(); else close(); }, set autopilot(v) { autopilot = v; },
  };
}
