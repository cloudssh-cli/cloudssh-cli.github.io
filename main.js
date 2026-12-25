import { ACCOUNTS, INSTANCES } from "./data.js";
import { matcher } from "./query.js";
import { createSpace } from "./space.js";
import { createTerminal } from "./terminal.js";

const $ = s => document.querySelector(s);
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fleet = ACCOUNTS[0].tables[0].ec2;                 // indexes into INSTANCES
const machines = fleet.map(i => INSTANCES[i]);
const sections = [...document.querySelectorAll("[data-crumb]")];

// ---- terminal ----
const term = createTerminal({ screen: $("#screen"), input: $("#keys"), still });
new IntersectionObserver((es, io) => { if (es.some(e => e.isIntersecting)) { term.autoplay(); io.disconnect(); } }, { threshold: .45 }).observe($(".tty"));
const PAD = [["↑", "ArrowUp"], ["↓", "ArrowDown"], ["enter", "Enter"], ["esc", "Escape"], ["/ search", "/"], ["S ssh", "S"], ["tab", "Tab"], ["←", "ArrowLeft"], ["→", "ArrowRight"], ["1 EC2", "1"], ["2 ECS", "2"], ["3 EKS", "3"], ["4 ASG", "4"], ["5 VPC", "5"], ["p profiles", "p"], ["? help", "?"]];
$("#pad").innerHTML = PAD.map(([t, k]) => `<button data-k="${k}">${t}</button>`).join("");
$("#pad").addEventListener("pointerdown", e => e.preventDefault());   // keep the phone keyboard as it is
$("#pad").addEventListener("click", e => { const k = e.target.dataset.k; if (k) term.press(k); });

// ---- copy buttons ----
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  const label = b.querySelector("b") ?? b;
  let ok = true;
  try { await navigator.clipboard.writeText(b.dataset.copy); } catch { ok = false; }
  if (!ok) { const c = b.parentElement.querySelector("code") ?? b.querySelector(".long"); getSelection().selectAllChildren(c); }
  label.textContent = ok ? "Copied" : "Selected";
  clearTimeout(b.t); b.t = setTimeout(() => { label.textContent = "Copy"; }, 1600);
});

// ---- 3D world ----
let space = null;
try { space = createSpace($("#space"), machines, { still }); } catch (e) { console.warn("cloudssh: 3D background off:", e); }
if (!space) { document.documentElement.classList.add("flat"); import("./flat.js").then(m => m.drawFlat($("#space"))); }

// ---- search ----
const q = $("#q"), chips = $("#chips");
const EXAMPLES = ["web", "!batch", "(web|api) east-1a", "batch east-1c", "bastion"];
chips.innerHTML = EXAMPLES.map(x => `<button>${x}</button>`).join("");
let matches = new Set();
function search() {
  const ok = matcher(q.value);
  matches = new Set(machines.flatMap((m, i) => ok(m.slice(0, 8)) ? [i] : []));
  $("#count").textContent = `${matches.size} of ${machines.length}`;
  for (const b of chips.children) b.setAttribute("aria-pressed", b.textContent === q.value);
  space?.setMatches(q.value.trim() ? matches : null);
  poke();
}
q.addEventListener("input", search);
q.addEventListener("keydown", e => { if (e.key === "Enter") q.blur(); });
chips.addEventListener("click", e => { if (e.target !== chips) { q.value = e.target.textContent; search(); } });

// ---- scroll position in sections, dwelling on each one ----
$("#crumbs").innerHTML = sections.map(s => `<a href="#${s.id}">&lt;${s.dataset.crumb}&gt;</a>`).join("");
let anchors = [], active = -1;
function measure() {
  const vh = innerHeight, y = scrollY;
  anchors = sections.map(s => { const r = s.getBoundingClientRect(); return r.top + y + (s.classList.contains("tall") ? (r.height - vh) / 2 : 0); });
  onScroll();
}
function stop() {
  const y = scrollY;
  let i = anchors.findLastIndex(a => y >= a - 1);
  if (i < 0) return 0;
  if (i >= anchors.length - 1) return anchors.length - 1;
  const f = Math.min(1, Math.max(0, (y - anchors[i]) / (anchors[i + 1] - anchors[i]) * 1.5 - .25));
  return still ? Math.round(i + f) : i + f * f * (3 - 2 * f);
}
function onScroll() {
  const now = Math.round(stop());
  if (now !== active) {
    active = now;
    [...$("#crumbs").children].forEach((a, i) => i === now ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"));
    $("#bar").classList.toggle("top", now === 0 || now === sections.length - 1);
  }
  poke();
}
addEventListener("scroll", onScroll, { passive: true });
new ResizeObserver(measure).observe(document.body);
addEventListener("resize", measure);

// ---- SSH into a machine: warp, then the terminal opens on it ----
let jumping = false;
function ssh(i) {
  if (jumping) return;
  const land = () => {
    $("#terminal").scrollIntoView({ behavior: "instant", block: "start" });
    term.connect(fleet[i]);
    const t = $(".tty"); t.classList.remove("arrive"); void t.offsetWidth; t.classList.add("arrive");
    term.focus();
  };
  if (!space || still) return land();
  jumping = true;
  const t0 = performance.now();
  let landed = false;
  const step = now => {
    const t = (now - t0) / 1000;
    space.state.warp = t < 1 ? t * t : Math.max(0, 1 - (t - 1) * 1.7);
    if (t >= 1 && !landed) { landed = true; land(); eased = stop(); }
    if (t < 1.6) return requestAnimationFrame(step);
    space.state.warp = 0; jumping = false;
  };
  requestAnimationFrame(step);
}
$("#go").addEventListener("click", () => ssh(machines.findIndex(m => m[1] === "web-prod-1")));

// ---- labels that follow racks, and picking ----
const tags = Array.from({ length: 9 }, () => $("#tags").appendChild(document.createElement("div")));
const featured = ["web-prod-1", "api-prod-2", "bastion-01", "legacy-ftp", "batch-worker-07", "batch-worker-40", "batch-worker-71", "ecs-prod-apps-2"].map(n => machines.findIndex(m => m[1] === n)).filter(i => i >= 0);
let hover = null;
function label(s) {
  let list = [];
  if (s > .75 && s < 1.5) list = featured;
  else if (s >= 1.6 && s < 2.4 && q.value.trim() && matches.size <= 8) list = [...matches];
  if (hover) list = [hover.i, ...list.filter(i => i !== hover.i)];
  const wide = innerWidth > innerHeight;
  tags.forEach((el, n) => {
    const o = space.items[list[n]];
    const show = o && o.vis && (o === hover || (o.depth > 7 && (wide ? o.sx > innerWidth * .47 : o.sy > innerHeight * .56) && o.sy < innerHeight - 90 && o.sx < innerWidth - 40));
    el.style.opacity = show ? 1 : 0;
    if (!show) return;
    const t = o === hover ? `ssh ${o.m[1]} · ${o.m[2]}` : o.m[1];
    if (el.textContent !== t) el.textContent = t;
    el.className = o === hover ? "hot" : "";
    const w = el.offsetWidth, x = Math.min(innerWidth - w - 8, Math.max(8, o.sx - w / 2));
    el.style.transform = `translate(${x}px,${o.sy - o.r * 1.35 - 26}px)`;
  });
}
const busy = t => t.closest("a,button,input,label,.tty,.keys,.bar,#install,.copy > *");
const pickable = () => { const s = space?.state.stop; return s > .6 && s < 2.45 && !jumping; };
// The ring of racks can be grabbed: sideways turns it, and with a mouse up and down tilts the view.
// On touch screens only sideways swipes arrive here (touch-action in style.css); the rest scrolls the page.
const grabbable = () => { const s = space?.state.stop; return s > .6 && !jumping && s < (q.value.trim() ? 1.5 : 2.4); };
let grab = null, dragged = false;
function grabStart(e) {
  dragged = false;
  if (!e.isPrimary || e.button || busy(e.target) || !grabbable()) return;
  grab = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, v: 0 };
  space.state.fling = 0;
}
function grabMove(e) {
  if (!grab || e.pointerId !== grab.id) return false;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
  if (!dragged) {
    if (Math.hypot(dx, dy) < 6) return false;         // still a click
    dragged = space.state.held = true;
    hover = null; space.setHover(-1); space.state.mouseOn = 0;
    document.body.classList.add("grabbing");
  }
  const a = space.drag(dx, e.pointerType === "mouse" ? dy : 0), dt = Math.max(1, e.timeStamp - grab.t) / 1000;
  grab.v += (a / dt - grab.v) * Math.min(1, dt * 25);
  grab.x = e.clientX; grab.y = e.clientY; grab.t = e.timeStamp;
  poke();
  return true;
}
function grabEnd(e) {
  if (!grab || (e.pointerId !== undefined && e.pointerId !== grab.id)) return;
  if (dragged && !still && e.timeStamp - grab.t < 90) space.state.fling = Math.max(-3, Math.min(3, grab.v));   // let go while moving
  space.state.held = false; grab = null;
  document.body.classList.remove("grabbing");
}
if (space) {
  addEventListener("pointerdown", grabStart);
  addEventListener("mousedown", e => { if (grab) e.preventDefault(); });   // no text selection while dragging
  addEventListener("pointerup", grabEnd);
  addEventListener("pointercancel", grabEnd);
  addEventListener("blur", grabEnd);
  addEventListener("pointermove", e => {
    if (grabMove(e)) return;
    space.state.mouse = [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2];
    space.state.mouseOn = 1;
    if (e.pointerType !== "mouse") return;
    hover = pickable() && !busy(e.target) ? space.pick(e.clientX, e.clientY) : null;
    space.setHover(hover ? hover.i : -1);
    document.body.style.cursor = hover ? "pointer" : grabbable() && !busy(e.target) ? "grab" : "";
    poke();
  }, { passive: true });
  const leave = () => { space.state.mouseOn = 0; hover = null; space.setHover(-1); };
  document.documentElement.addEventListener("pointerleave", leave);
  addEventListener("pointerup", e => { if (e.pointerType !== "mouse") leave(); });
  addEventListener("pointercancel", leave);
  addEventListener("click", e => {
    if (dragged) { dragged = false; return; }             // the end of a drag, not a click
    if (busy(e.target)) return;
    if (pickable()) { const o = space.pick(e.clientX, e.clientY); if (o) ssh(o.i); }
    else if (space.state.stop < .5 && !still) space.flash(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  });
}

// ---- the loop: continuous, or only when something changed if motion is reduced ----
let eased = 0, last = 0, queued = false, slow = [], skip = false;
function render(dt) {
  if (space.lost) return;
  const to = stop();
  eased = still ? to : eased + (to - eased) * (1 - Math.exp(-dt * 7));
  space.state.stop = eased;
  space.frame(dt); label(eased);
}
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  if (eased > 3.9 && !jumping && (skip = !skip)) return;   // half rate behind the terminal
  last = now;
  render(Math.min(.05, raw));
  if (raw < .25 && eased < 3.9) slow.push(raw);
  if (slow.length === 50) { slow.sort((a, b) => a - b); if (slow[25] > .023) space.slower(); slow = []; }
}
function poke() {
  if (!space || !still || queued) return;
  queued = true; requestAnimationFrame(() => { queued = false; render(0); });
}
measure(); search();
if (space && !still) { eased = stop(); requestAnimationFrame(t => { last = t; loop(t); }); }
document.fonts?.ready.then(poke);
