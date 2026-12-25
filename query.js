// The app's search language (internal/query/query.go), ported so that the page and the
// simulated terminal answer exactly like cloudssh does.
//   space  AND between whole conditions      &  AND (binds tighter than |)
//   | ,    OR        !  NOT        ( )  group        \  makes the next character plain
export function parse(text) {
  const raw = [];
  let cur = "", has = false;
  const flush = () => { if (has) raw.push({ op: "", text: cur }); cur = ""; has = false; };
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === "\\") { if (i + 1 < chars.length) { cur += chars[++i]; has = true; } }
    else if (c === " " || c === "\t") { flush(); raw.push({ op: " " }); }
    else if ("()|&".includes(c)) { flush(); raw.push({ op: c }); }
    else if (c === ",") { flush(); raw.push({ op: "|" }); }
    else if (c === "!" && !has) raw.push({ op: "!" });
    else { cur += c; has = true; }
  }
  flush();

  // spaces next to an operator mean nothing
  const toks = [];
  raw.forEach((t, i) => {
    if (t.op === " ") {
      const prev = toks[toks.length - 1], next = raw[i + 1];
      if (!prev || (prev.op && "|&(!".includes(prev.op)) || !next || (next.op && "|&) ".includes(next.op))) return;
    }
    toks.push(t);
  });

  let pos = 0;
  const peek = () => toks[pos]?.op;
  const join = (kind, kids) => kids.length < 2 ? kids[0] ?? null : { kind, kids };
  const list = (next, sep, kind) => depth => {
    const kids = [];
    for (;;) {
      const n = next(depth);
      if (n) kids.push(n);
      if (peek() !== sep) return join(kind, kids);
      pos++;
    }
  };
  function unary(depth) {
    const t = toks[pos];
    if (!t || (t.op && " |&)".includes(t.op))) return null;
    pos++;
    if (t.op === "!") { const n = unary(depth); return n && { kind: "not", kids: [n] }; }
    if (t.op === "(") { const n = seq(depth + 1); if (peek() === ")") pos++; return n; }
    return { kind: "term", term: t.text };
  }
  const tight = list(unary, "&", "and"), or = list(tight, "|", "or");
  function seq(depth) {
    const kids = [];
    while (pos < toks.length) {
      if (peek() === " ") { pos++; continue; }
      if (peek() === ")") { if (depth > 0) break; pos++; continue; }
      const n = or(depth);
      if (n) kids.push(n);
    }
    return join("and", kids);
  }
  return seq(0);
}

function evaluate(n, text) {
  switch (n.kind) {
    case "term": return text.includes(n.term);
    case "not": return !evaluate(n.kids[0], text);
    case "and": return n.kids.every(k => evaluate(k, text));
    default: return n.kids.some(k => evaluate(k, text));
  }
}

/** matcher("web|api !canary") returns a function that tests a table row (its cells). */
export function matcher(query) {
  const root = parse(query.toLowerCase());
  return cells => !root || evaluate(root, cells.join("\0").toLowerCase());
}
