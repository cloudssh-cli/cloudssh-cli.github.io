// A simulation of `cloudssh --demo` for the browser: the same sample data, keys,
// colours and layout as the app at v0.2.0. It never touches the network.
import { ACCOUNTS, INSTANCES } from "./data.js";
import { matcher } from "./query.js";

const LOGO = String.raw`   ________    ____  __  ______     __________ __  __
  / ____/ /   / __ \/ / / / __ \   / ___/ ___// / / /
 / /   / /   / / / / / / / / / /   \__ \\__ \/ /_/ /
/ /___/ /___/ /_/ / /_/ / /_/ /   ___/ /__/ / __  /
\____/_____/\____/\____/_____/   /____/____/_/ /_/`;
const EC2_COLS = ["ID", "Name", "Type", "AZ", "Private IP", "Public IP", "ASG Name", "State"];
const SHORT = { "auto-scaling-group": "asg", state: "state", "instance-id": "id", "subnet-id": "subnet", "vpc-id": "vpc" };
const STATE = { running: "ok", available: "ok", active: "ok", pending: "warn", stopping: "warn", stopped: "err" };
const GAP = 3;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// symbols the font may lack are boxed to one column so that the grid never shifts
const text = s => esc(s).replace(/[▲▼▶●←→]/g, c => `<i>${c}</i>`);
const span = (cls, s) => `<span class="${cls}">${text(s)}</span>`;
const fit = (s, w) => { const c = [...String(s)]; return c.length > w ? c.slice(0, Math.max(0, w - 1)).join("") + (w > 0 ? "…" : "") : c.join("") + " ".repeat(w - c.length); };
const wrap = (s, w) => {
  const out = [""];
  for (const word of s.split(" ")) {
    let last = out[out.length - 1];
    if (last && (last + " " + word).length > w) out.push(last = "");
    let next = last ? last + " " + word : word;
    while (next.length > w) { out[out.length - 1] = next.slice(0, w); next = next.slice(w); out.push(next); }
    out[out.length - 1] = next;
  }
  return out;
};

export function createTerminal({ screen, input, still = false }) {
  let cols = 80, rows = 24;
  let mode = "shell";            // shell | splash | app | remote
  let line = "", log = [];       // the shell's input line and scrollback (html)
  let history = [], hpos = 0;
  let account, views, current, previous, overlay = null, status = "", host = null, timer = 0;
  let ran = false;

  // ---- screens (one stack per view, like the app) ----
  const makeScreen = t => {
    const s = { t, query: "", editing: false, cursor: 0, top: 0, left: 0 };
    if (t.ec2) { s.cols = EC2_COLS; s.num = []; s.rows = t.ec2.map(i => ({ c: INSTANCES[i].slice(0, 8), i })); s.sort = [1, false]; }
    else { s.cols = t.cols; s.num = t.num; s.rows = t.rows; s.sort = [...t.sort]; }
    s.initial = [...s.sort];
    return s;
  };
  const useAccount = a => { account = a; views = a.tables.map(t => [makeScreen(t)]); current = 0; previous = 0; overlay = null; status = `All ${top().rows.length} loaded`; };
  const stack = () => current === "profiles" ? [profiles] : views[current];
  const top = () => { const s = stack(); return s[s.length - 1]; };
  let profiles;
  const profileScreen = () => makeScreen({
    key: "profiles", name: "Profiles", crumb: "profiles", num: [], sort: [1, false], cols: ["Active", "Profile", "Auth", "Region", "Details"],
    rows: ACCOUNTS.map(a => ({ c: [a === account ? "●" : "", a.name, a.auth, a.region, a.detail], account: a })),
  });
  const visible = s => {
    const ok = matcher(s.query), [col, desc] = s.sort, out = s.rows.filter(r => ok(r.c));
    if (col >= 0) out.sort((a, b) => (s.num.includes(col) ? a.c[col] - b.c[col] : a.c[col] < b.c[col] ? -1 : a.c[col] > b.c[col] ? 1 : 0) * (desc ? -1 : 1));
    return out;
  };
  // shift+letter per column: word initials first, then other letters (S F R G are taken)
  const sortKeys = names => {
    const used = new Set("SFRG");
    return names.map(n => {
      for (const c of (n.split(" ").map(w => w[0]).join("") + n).toUpperCase()) if (/[A-Z]/.test(c) && !used.has(c)) { used.add(c); return c; }
      return "";
    });
  };

  // ---- drawing ----
  function measure() {
    const probe = document.createElement("span");
    probe.textContent = "0".repeat(50); probe.style.cssText = "position:absolute;visibility:hidden";
    screen.append(probe);
    const cs = getComputedStyle(screen), r = probe.getBoundingClientRect();
    const w = screen.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), h = screen.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    probe.remove();
    if (r.width) { cols = Math.max(24, Math.floor(w / (r.width / 50))); rows = Math.max(12, Math.floor(h / parseFloat(cs.lineHeight))); }
  }

  function header() {
    const s = top(), k = overlay?.kind === "dashboard" ? null : s;
    const infos = [["Cloud", `aws · ${account.region} · demo`], ["Account", account.account], ["Auth", `${account.access} · ${account.principal}`]];
    if (k?.t.filter) infos.push(["Filter", k.t.filter.map(([a, b]) => `${SHORT[a] || a}=${b}`).join(" ")]);
    const action = !k ? [] : k.t.key === "profiles" ? [["enter", "Use profile"]] : k.t.ec2 ? [["enter/S", "SSH session"]] : [["enter", k.t.hint]];
    const hints = [["?", "Help"], ...action, ...(k ? [["/ f s", "Open search"], ["r", "Refresh data"], ["R", "Reset defaults"]] : []),
      ...(k && stack().length > 1 ? [["esc", "Go back"]] : []), ["1-5", "Switch view"], ["p", "Profiles"], ["d", "Dashboard"], ["q", "Quit"]];
    const width = Math.max(...infos.map(([a, b]) => a.length + b.length + 2));
    const columns = [];
    let used = width + 2;
    for (let i = 0; i < hints.length; i += 5) {
      const c = hints.slice(i, i + 5), a = Math.max(...c.map(h => h[0].length + 2)), b = Math.max(...c.map(h => h[1].length));
      if (used + a + b + 4 > cols) break;
      used += a + b + 4; columns.push({ c, a, b });
    }
    const n = columns.length ? 5 : 4;
    return Array.from({ length: n }, (_, r) => {
      const [a, b] = infos[r] || ["", ""], left = a ? span("mag b", a + ":") + " " + span("sky", fit(b, Math.min(b.length, cols - a.length - 2))) : "";
      const right = columns.map(({ c, a, b }) => c[r] ? span("mag b", fit(`<${c[r][0]}>`, a)) + " " + span("mute", fit(c[r][1], b)) : " ".repeat(a + b + 1)).join("   ");
      return `<div class="row split"><span>${left}</span><span>${right}</span></div>`;
    }).join("");
  }

  function table(s, height) {
    const list = visible(s), inner = cols - 2, view = Math.max(1, height - 3);
    s.cursor = Math.max(0, Math.min(s.cursor, list.length - 1));
    if (s.cursor < s.top) s.top = s.cursor;
    if (s.cursor >= s.top + view) s.top = s.cursor - view + 1;
    s.top = Math.max(0, Math.min(s.top, Math.max(0, list.length - view)));
    const label = i => s.cols[i] + (i === s.sort[0] ? (s.sort[1] ? " ▼" : " ▲") : "");
    const widths = s.cols.map((_, i) => Math.max(label(i).length, ...s.rows.map(r => r.c[i].length)));
    const shown = [];
    let used = 0;
    for (let i = s.left; i < s.cols.length; i++) {
      const gap = shown.length ? GAP : 0, room = inner - 4 - used - gap;
      if (widths[i] <= room) { shown.push([i, widths[i]]); used += gap + widths[i]; continue; }
      if (!shown.length || room >= Math.min(widths[i], 8)) shown.push([i, Math.max(1, room)]);
      break;
    }
    const last = shown[shown.length - 1];
    s.more = last && (last[0] < s.cols.length - 1 || last[1] < widths[last[0]]);
    const pad = " ".repeat(GAP);
    let html = `<div class="row split"><span>${s.left ? span("mag b", "«") + " " : "  "}${shown.map(([i, w]) => span(i === s.sort[0] ? "mag b" : "strong b", fit(label(i), w))).join(pad)}</span><span class="mag b">${s.more ? "»" : ""}</span></div>`;
    list.slice(s.top, s.top + view).forEach((r, n) => {
      const at = s.top + n, on = at === s.cursor;
      html += `<div class="row${on ? " sel" : ""}" data-row="${at}">  ` + shown.map(([i, w]) => { const c = fit(r.c[i], w), k = !on && STATE[r.c[i].toLowerCase()]; return k ? span(k, c) : text(c); }).join(pad) + "</div>";
    });
    if (!list.length) html += `<div class="row center mute">${s.query ? "nothing matches; esc clears the search" : "nothing here in the sample data"}</div>`;
    const count = s.query ? `${list.length}/${s.rows.length}` : s.rows.length;
    return panel(`${span("mag b", s.t.name)}${span("strong", `[${count}]`)}${span("cyan", s.query ? `</${s.query}>` : "<all>")}`, html, height);
  }

  const panel = (title, body, height) => `<div class="panel" style="height:${height - 1}lh"><div class="title"><span>${title}</span></div>${body}</div>`;

  function searchBox(s) {
    if (!s.editing) return "";
    const body = s.query ? text(s.query) + `<b class="cur"> </b>` : `<b class="cur"> </b>` + span("mute", "Enter your search string here...");
    return `<div class="panel" style="height:2lh"><div class="row"> ${span("mag b", "/")} ${body}</div></div>`;
  }

  const logo = () => {
    if (cols < 56) return `<div class="row center b sky">c l o u d s s h</div>`;
    return LOGO.split("\n").map(l => `<div class="row center b sky">${esc(fit(l, 54))}</div>`).join("");
  };

  function dashboard(height) {
    const list = [["d, 0", "Dashboard", "This dashboard"], ...account.tables.map((t, i) => [String(i + 1), t.label, "List and open " + t.label.toLowerCase()]), ["p", "Profiles", "Switch the sign-in profile"], ["?", "Help", "All key bindings"], ["q", "Quit", "Quit application"]];
    const wide = cols > 78, roomy = height > 7 + list.length * 2 + 2;
    const cell = ([a, b, c], cls) => `<div class="row center" ${cls ? "" : `data-key="${a[0]}"`}>${span(cls || "mag b", fit(a, 11))}   ${span(cls || "cyan", fit(b, 22))}${wide ? "   " + span(cls || "sky", fit(c, 35)) : ""}</div>`;
    const gap = roomy ? `<div class="row"></div>` : "";
    return panel(span("mag b", "Dashboard"), (height > list.length + 9 ? logo() + `<div class="row"></div>` : "") + cell(["Shortcut(s)", "Screen", "Description"], "strong b") + list.map(e => gap + cell(e)).join(""), height);
  }

  function help(height) {
    const s = top(), keys = sortKeys(s.cols);
    const sections = [
      ["Table", [["↑↓ j k", "move"], ["g G", "top, bottom"], ["← → h l", "scroll columns"], ["enter", "open row or ssh"], ["S", "ssh"], ["esc [", "back"]]],
      ["Data", [["/ f s", "search"], ["r", "refresh"], ["R", "reset search and sort"]]],
      ["Search", [["a b  a&b", "and"], ["a|b  a,b", "or"], ["!a", "not"], ["( )", "group"], ["web&(api|db)", "web and either api or db"]]],
      ["Sort: shift +", s.cols.map((c, i) => [keys[i], c]).filter(e => e[0])],
      ["Views", [["d 0", "Dashboard"], ["-", "toggle with the previous view"], ...account.tables.map((t, i) => [String(i + 1), t.label]), ["p", "Profiles"], ["q", "Quit"]]],
      ["Dialogs", [["tab ↑↓", "next field"], ["← →", "change a choice"], ["enter", "connect"], ["esc", "cancel"]]],
    ];
    const html = sections.map(([t, l]) => `<section><div>${span("mute", "── ")}${span("head b", t)}</div>${l.map(([a, b]) => `<div>  ${span("key b", fit(a, 13))}${span("mute", b)}</div>`).join("")}</section>`).join("");
    return panel(`${span("head b", "Help")} ${span("mute", "(esc to close)")}`, `<div class="help" style="height:${height - 2}lh"><div>${html}</div></div>`, height);
  }

  // ---- the ssh dialog ----
  function openDialog(i) {
    const [id, name, , , priv, pub, , , user] = INSTANCES[i];
    const both = priv && pub;
    overlay = { kind: "ssh", i, id, name, priv, pub, user, usePublic: !priv, connect: false, at: 0, fields: ["user", ...(both ? ["address"] : []), "method"] };
  }
  const address = o => o.usePublic ? o.pub : o.priv;
  const command = o => `ssh ${o.connect ? "-i <EC2 Instance Connect> -o IdentitiesOnly=yes " : ""}${o.user ? o.user + "@" : ""}${address(o)}`;
  function dialog(o, height) {
    const w = Math.min(cols - 2, 78), f = o.fields[o.at];
    const label = (k, t) => `<div class="row" data-field="${k}">${f === k ? span("mag b", "▶ " + t) : "  " + span("strong", t)}</div>`;
    const radio = (on, t, d, k) => `<span data-toggle="${k}">${on ? span("mag b", "(•)") : "(•)".replace("•", " ")} ${text(t)} ${span("mute", d)}</span>`;
    const pair = (a, b) => w > 72 ? `<div class="row">  ${a}   ${b}</div>` : `<div class="row">  ${a}</div><div class="row">  ${b}</div>`;
    const blank = height > 22 ? `<div class="row"></div>` : "";
    const hints = "tab next · ← → change · enter connect · esc cancel";
    const body = blank + label("user", "User") + `<div class="row">  ${text(o.user)}${f === "user" ? `<b class="cur"> </b>` : ""}</div>` + blank
      + (o.fields.includes("address") ? label("address", "Address") + pair(radio(!o.usePublic, "Private", o.priv, "address"), radio(o.usePublic, "Public", o.pub, "address")) + blank : "")
      + label("method", "Method") + pair(radio(!o.connect, "SSH key", "your keys / agent", "method"), radio(o.connect, "EC2 Instance Connect", "temporary key", "method")) + blank
      + `<div class="row">  ${span("strong", "Command")}</div>` + wrap(command(o), w - 6).map(l => `<div class="row">  ${span("cyan", l)}</div>`).join("") + blank
      + wrap(hints, w - 6).map(l => `<div class="row">  ${span("mute", l)}</div>`).join("");
    return `<div class="dialog" style="height:${height}lh"><div class="panel" style="width:${w}ch"><div class="title"><span>${span("mag b", "SSH => " + o.name)}</span></div>${body}</div></div>`;
  }

  function app() {
    const s = top(), head = header(), headRows = head.split('class="row split"').length - 1, height = rows - headRows - 2 - (s.editing ? 3 : 0);
    const body = overlay?.kind === "ssh" ? dialog(overlay, height) : overlay?.kind === "help" ? help(height) : overlay?.kind === "dashboard" ? dashboard(height) : searchBox(s) + table(s, height);
    const crumbs = overlay?.kind === "dashboard" ? ["dashboard"] : stack().map(x => x.t.crumb);
    return head + body + `<div class="row">${crumbs.map((c, i) => `<span class="crumb${i === crumbs.length - 1 ? " on" : ""}">&lt;${esc(c)}&gt;</span>`).join(" ")}</div><div class="row center cyan">${text(fit(status, Math.min(status.length, cols)))}</div>`;
  }

  const prompt = () => mode === "remote" ? `${span("ok b", (host.user || "demo") + "@" + address(host))}:${span("head b", "~")}$ ` : span("cyan b", "$ ");
  function draw() {
    if (mode === "app") screen.innerHTML = app();
    else if (mode === "splash") screen.innerHTML = `<div class="splash">${logo()}<div class="row"></div><div class="row center mute">loading demo data...</div></div>`;
    else {
      screen.innerHTML = `<div class="log">${log.map(l => `<div>${l || " "}</div>`).join("")}<div>${prompt()}${text(line)}<b class="cur"> </b></div></div>`;
      screen.scrollTop = screen.scrollHeight;
    }
    screen.dataset.mode = mode;
    // phones: only ask for the keyboard where there is something to type
    input.inputMode = wantsText() ? "text" : "none";
  }
  const wantsText = () => mode === "shell" || mode === "remote" || (mode === "app" && (overlay ? overlay.kind === "ssh" && overlay.fields[overlay.at] === "user" : top().editing));

  // ---- what keys do ----
  function start(done) {
    clearTimeout(timer);
    mode = "splash"; line = ""; useAccount(ACCOUNTS[0]); draw();
    timer = setTimeout(() => { mode = "app"; draw(); done?.(); }, still ? 0 : 750);
  }
  function openRemote(o) {
    host = o; mode = "remote"; line = "";
    const facts = [["User", o.user], ["Address", address(o)], ...(o.connect ? [["Key", "EC2 Instance Connect (temporary key)"], ["Offers", "only this key (IdentitiesOnly)"]] : []), ["Command", command(o)]];
    log = [span("mute", "[demo] nothing is sent anywhere; this is what would have run (type exit to return)"),
      `<div class="facts">${facts.map(([a, b]) => `<span>${text(a)}</span><span>${text(b)}</span>`).join("")}</div>`];
  }
  function connect() { const o = overlay; overlay = null; openRemote(o); }

  function run(cmd) {
    log.push(prompt() + text(line));
    const [name, ...args] = cmd.trim().split(/\s+/), say = (...l) => log.push(...l.map(x => text(x)));
    if (cmd.trim()) { history.push(cmd); hpos = history.length; }
    line = "";
    if (!name) return;
    if (name === "clear") { log = []; return; }
    if (mode === "remote") {
      if (name === "exit" || name === "logout") { mode = "app"; log = []; status = "ssh session ended"; return; }
      if (name === "whoami") return say(host.user || "demo");
      if (name === "hostname") return say(host.name);
      if (name === "echo") return say(args.join(" "));
      if (name === "help") return say("Pretend shell on " + host.name + ". Try whoami, hostname, or exit to go back to cloudssh.");
      return say(`${name}: this shell is only pretend; type exit to go back to cloudssh`);
    }
    if (name === "cloudssh") {
      if (args.includes("--demo")) return start();
      return say("This page has no AWS credentials, and never asks for any.", "Run cloudssh --demo to use the built-in sample data.");
    }
    if (name === "brew" || name === "curl") return say("That one is for your own terminal. Here, try: cloudssh --demo");
    if (name === "echo") return say(args.join(" "));
    if (name === "help") return say("cloudssh --demo   browse the sample fleet and SSH into it", "clear             clear the screen");
    if (name === "exit") return say("Nowhere to go back to. Try: cloudssh --demo");
    say(`${name}: command not found. Try: cloudssh --demo`);
  }

  function open() {
    const s = top(), row = visible(s)[s.cursor];
    if (!row) return;
    if (row.account) { useAccount(row.account); status = "signed in · " + account.access; return; }
    if (row.i !== undefined) return openDialog(row.i);
    if (row.d) { const n = makeScreen(row.d); stack().push(n); status = `All ${n.rows.length} loaded`; } else if (row.e) status = row.e;
  }
  const goto = v => { if (v !== current) { previous = current; current = v; } overlay = null; status = `All ${top().rows.length} loaded`; };

  function key(k) {
    if (mode === "splash") return;
    if (mode !== "app") {
      if (k === "Enter") run(line);
      else if (k === "Backspace") line = line.slice(0, -1);
      else if (k === "ArrowUp" && history.length) line = history[hpos = Math.max(0, hpos - 1)] ?? "";
      else if (k === "ArrowDown") line = history[hpos = Math.min(history.length, hpos + 1)] ?? "";
      else if (k.length === 1 && line.length < 200) line += k;
      return draw();
    }
    const s = top(), o = overlay;
    if (o?.kind === "ssh") {
      const f = o.fields[o.at], n = o.fields.length;
      if (k === "Escape") overlay = null;
      else if (k === "Enter") connect();
      else if (k === "Tab" || k === "ArrowDown") o.at = (o.at + 1) % n;
      else if (k === "ShiftTab" || k === "ArrowUp") o.at = (o.at + n - 1) % n;
      else if (f === "user") { if (k === "Backspace") o.user = o.user.slice(0, -1); else if (k.length === 1 && /[\w.@-]/.test(k) && o.user.length < 32) o.user += k; }
      else if (["ArrowLeft", "ArrowRight", " "].includes(k)) toggle(f);
      return draw();
    }
    if (o?.kind === "help") { if (["Escape", "?", "q"].includes(k)) overlay = o.back ?? null; else if (/^(ArrowDown|j|ArrowUp|k)$/.test(k)) { screen.querySelector(".help").scrollTop += /Down|j/.test(k) ? 40 : -40; return; } return draw(); }
    if (s.editing && !o) {
      if (k === "Enter") s.editing = false;
      else if (k === "Escape") { s.editing = false; s.query = ""; }
      else if (k === "Backspace") s.query = s.query.slice(0, -1);
      else if (k === "ArrowDown" || k === "ArrowUp") s.cursor += k === "ArrowDown" ? 1 : -1;
      else if (k.length === 1 && s.query.length < 60) { s.query += k; s.cursor = 0; }
      return draw();
    }
    // works everywhere
    if (/^[1-5]$/.test(k)) goto(k - 1);
    else if (k === "d" || k === "0") overlay = { kind: "dashboard" };
    else if (k === "p") { profiles = profileScreen(); goto("profiles"); }
    else if (k === "-") goto(previous);
    else if (k === "?") overlay = { kind: "help", back: o };
    else if (k === "q") { mode = "shell"; log = []; line = ""; }
    else if (!o) {
      const page = Math.max(1, rows - 11);
      const move = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1, PageDown: page, PageUp: -page, G: 1e6, End: 1e6, g: -1e6, Home: -1e6 }[k];
      const sortCol = sortKeys(s.cols).indexOf(k);
      if (move) s.cursor += move;
      else if (k === "ArrowRight" || k === "l") { if (s.more) s.left++; }
      else if (k === "ArrowLeft" || k === "h") s.left = Math.max(0, s.left - 1);
      else if (k === "Enter") open();
      else if (k === "S") { const r = visible(s)[s.cursor]; if (r?.i !== undefined) openDialog(r.i); else status = "ssh works on instances: open a row until you reach one"; }
      else if (k === "/" || k === "f" || k === "s") s.editing = true;
      else if (k === "Escape" || k === "[") { if (s.query) s.query = ""; else if (current === "profiles") goto(previous === "profiles" ? 0 : previous); else if (stack().length > 1) stack().pop(); }
      else if (k === "r") status = "refreshed";
      else if (k === "R") { s.query = ""; s.sort = [...s.initial]; s.cursor = 0; status = "search and sort reset"; }
      else if (k === "F") status = "Server-side filters are in the real app: cloudssh --demo";
      else if (sortCol >= 0) s.sort = [sortCol, s.sort[0] === sortCol && !s.sort[1]];
    }
    draw();
  }
  function toggle(f) { if (f === "address") overlay.usePublic = !overlay.usePublic; else if (f === "method") overlay.connect = !overlay.connect; }

  // ---- events: a transparent <input> receives the typing, so phones get a keyboard ----
  const NAMED = /^(Enter|Escape|Backspace|Tab|Arrow(Up|Down|Left|Right)|PageUp|PageDown|Home|End)$/;
  input.value = "x";
  input.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.key === "Tab" && overlay?.kind !== "ssh") return;       // leave Tab to the page
    if (e.key.length !== 1 && !NAMED.test(e.key)) return;
    e.preventDefault(); key(e.key === "Tab" && e.shiftKey ? "ShiftTab" : e.key);
  });
  input.addEventListener("input", e => {                            // Android keyboards only say this
    if (e.inputType?.startsWith("delete")) key("Backspace"); else for (const c of e.data ?? "") key(c);
    input.value = "x";
  });
  const mouse = matchMedia("(pointer: fine)");
  const focus = () => { if (mouse.matches || wantsText()) input.focus({ preventScroll: true }); };
  screen.addEventListener("click", e => {
    const el = e.target.closest("[data-row],[data-key],[data-toggle],[data-field]"), d = el?.dataset;
    if (d?.row) { const s = top(); if (s.cursor === +d.row) key("Enter"); else { s.cursor = +d.row; draw(); } }
    else if (d?.key) key(d.key);
    else if (d?.toggle) { overlay.at = overlay.fields.indexOf(d.toggle); toggle(d.toggle); draw(); }
    else if (d?.field) { overlay.at = overlay.fields.indexOf(d.field); draw(); }
    focus();
  });
  new ResizeObserver(() => { measure(); draw(); }).observe(screen);
  document.fonts?.ready.then(() => { measure(); draw(); });
  measure(); draw();

  return {
    press(k) { key(k); if (wantsText() && k !== "Enter") input.focus({ preventScroll: true }); else if (!wantsText() && !mouse.matches) input.blur(); },
    focus,
    /** Types and runs `cloudssh --demo`, once, the first time the terminal is seen. */
    autoplay() {
      if (ran || mode !== "shell" || line) return;
      ran = true;
      const cmd = "cloudssh --demo";
      if (still) { line = cmd; run(cmd); return draw(); }
      const type = n => { if (mode !== "shell" || line !== cmd.slice(0, n)) return; if (n === cmd.length) { run(cmd); return draw(); } line += cmd[n]; draw(); timer = setTimeout(type, 45, n + 1); };
      timer = setTimeout(type, 350, 0);
    },
    /** Opens a session on INSTANCES[i]; exit returns to the list with that machine selected. */
    connect(i) {
      clearTimeout(timer); ran = true; useAccount(ACCOUNTS.find(a => a.tables[0].ec2.includes(i))); mode = "app";
      const s = top(); s.cursor = visible(s).findIndex(r => r.i === i);
      openDialog(i); connect(); draw();
    },
  };
}
