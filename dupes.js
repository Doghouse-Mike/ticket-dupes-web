// Duplicate-email finder for helpdesk ticket exports.
// Pure functions only (no DOM), so the same file runs in the page and in Node tests.
// Port of the `ticket-dupes` command-line script; keep the two in step.

const COMMON = `gmail.com googlemail.com hotmail.com hotmail.co.uk hotmail.de hotmail.fr
hotmail.nl hotmail.se hotmail.it hotmail.es icloud.com me.com mac.com yahoo.com
yahoo.co.uk yahoo.de yahoo.fr ymail.com outlook.com outlook.de live.com live.co.uk
live.nl live.se aol.com aol.co.uk btinternet.com sky.com gmx.de gmx.net gmx.at
gmx.com web.de t-online.de freenet.de arcor.de ziggo.nl msn.com virginmedia.com
talktalk.net ntlworld.com protonmail.com proton.me mail.com`.split(/\s+/);

// Real domains that look like typos of a common one: never "correct" these.
const NOT_TYPOS = new Set(`myyahoo.com online.de online.nl mail.com home.nl planet.nl
live.at outlook.at aol.co.uk yahoo.in yahoo.ro yahoo.se`.split(/\s+/));

// Different domains that deliver to the same inbox: grouped, but not called typos.
const ALIASES = new Map([["googlemail.com", "gmail.com"]]);

const REAL_TLDS = new Set(`com net org de nl se fr at be uk co.uk it es dk no fi ie ch pl
ro in ru eu au com.au nu lv sk biz email me io co us ca`.split(/\s+/));

const COMMON_SET = new Set(COMMON);

// Edit distance where swapping two adjacent letters counts as one edit; capped.
function lev(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) >= cap) return cap;
  const d = [];
  for (let i = 0; i <= a.length; i++) {
    d.push(new Array(b.length + 1).fill(0));
    d[i][0] = i;
  }
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return Math.min(d[a.length][b.length], cap);
}

function splitTld(d) {
  const parts = d.split(".");
  if (parts.length >= 3 && REAL_TLDS.has(parts.slice(-2).join("."))) {
    return [parts.slice(0, -2).join("."), parts.slice(-2).join(".")];
  }
  return [parts.slice(0, -1).join("."), parts[parts.length - 1]];
}

function domainFix(d, counts) {
  if (COMMON_SET.has(d) || NOT_TYPOS.has(d) || (counts.get(d) || 0) > 2) return d;
  let best = null;
  for (const c of COMMON) {
    const dist = lev(d, c);
    if (dist > (c.length >= 8 ? 2 : 1)) continue; // short domains (me.com) need a closer match
    const [body, tld] = splitTld(d);
    const [cbody, ctld] = splitTld(c);
    if (body === cbody && REAL_TLDS.has(tld) && tld !== ctld) continue; // another real country domain
    if (best === null || dist < best[0] ||
        (dist === best[0] && (counts.get(c) || 0) > (counts.get(best[1]) || 0))) {
      best = [dist, c];
    }
  }
  return best ? best[1] : d;
}

// True if long is short with exactly one character inserted.
function oneInsert(s, l) {
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.slice(i) === l.slice(i + 1);
}

function localTypo(a, b) {
  if (a.replace(/\./g, "") === b.replace(/\./g, "")) return true;
  if (Math.abs(a.length - b.length) !== 1 || Math.min(a.length, b.length) < 8) return false;
  return a.length < b.length ? oneInsert(a, b) : oneInsert(b, a);
}

const splitAt = (e) => {
  const i = e.lastIndexOf("@");
  return i < 0 ? ["", e] : [e.slice(0, i), e.slice(i + 1)];
};
const alias = (e) => {
  const [local, d] = splitAt(e);
  return `${local}@${ALIASES.get(d) || d}`;
};
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const countDots = (s) => s.split(".").length - 1;

// RFC 4180 CSV parser: quoted fields, doubled quotes, newlines inside quotes, BOM.
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

function toCSV(rows) {
  return rows.map((r) => r.map((v) => {
    v = String(v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }).join(",")).join("\r\n") + "\r\n";
}

// Main entry: CSV text in, result object out. Throws Error with a readable message.
function findDupes(text) {
  const table = parseCSV(text);
  if (table.length < 2) throw new Error("The file has no ticket rows.");
  const header = table[0].map((h) => h.trim());
  const col = (name) => header.indexOf(name);
  for (const name of ["Ticket ID", "Email"]) {
    if (col(name) < 0) {
      throw new Error(`This doesn't look like a ticket export: there's no "${name}" column ` +
        `(columns found: ${header.join(", ")}).`);
    }
  }
  const iT = col("Ticket ID"), iE = col("Email"), iA = col("Agent");
  const hasAgent = iA >= 0;
  const rowCount = table.length - 1;

  const tickets = [];
  for (const r of table.slice(1)) {
    const email = (r[iE] || "").trim();
    if (email) tickets.push({ id: (r[iT] || "").trim(), agent: hasAgent ? (r[iA] || "").trim() : "", email, raw: r });
  }

  // 1. fix domain typos
  const domCounts = new Map();
  for (const t of tickets) {
    const d = splitAt(t.email.toLowerCase())[1];
    domCounts.set(d, (domCounts.get(d) || 0) + 1);
  }
  const fixed = new Map();
  for (const t of tickets) {
    const lo = t.email.toLowerCase();
    const [local, d] = splitAt(lo);
    fixed.set(lo, alias(`${local}@${domainFix(d, domCounts)}`));
  }

  // 2. merge local-part typos on the same domain (union-find); the address used on
  //    more tickets (then the one with more dots, then the longer one) is canonical
  const use = new Map();
  for (const t of tickets) {
    const f = fixed.get(t.email.toLowerCase());
    use.set(f, (use.get(f) || 0) + 1);
  }
  const parent = new Map([...use.keys()].map((a) => [a, a]));
  const find = (a) => {
    while (parent.get(a) !== a) {
      parent.set(a, parent.get(parent.get(a)));
      a = parent.get(a);
    }
    return a;
  };
  const keyOf = (x) => [use.get(x), countDots(x), x.length];
  const better = (x, y) => { // Python max(): first wins ties
    const kx = keyOf(x), ky = keyOf(y);
    for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) return kx[i] > ky[i] ? x : y;
    return x;
  };
  const byDom = new Map();
  for (const a of use.keys()) {
    const d = splitAt(a)[1];
    if (!byDom.has(d)) byDom.set(d, []);
    byDom.get(d).push(a);
  }
  for (const addrs of byDom.values()) {
    addrs.sort((x, y) => x.length - y.length);
    for (let i = 0; i < addrs.length; i++) {
      const a = addrs[i], la = splitAt(a)[0];
      for (const b of addrs.slice(i + 1)) {
        const lb = splitAt(b)[0];
        if (lb.length - la.replace(/\./g, "").length > 1 && lb.length - la.length > 1) break;
        if (localTypo(la, lb)) {
          const ra = find(a), rb = find(b);
          if (ra !== rb) {
            const keep = better(ra, rb);
            parent.set(ra, keep); parent.set(rb, keep); parent.set(keep, keep);
          }
        }
      }
    }
  }

  const root = (e) => find(fixed.get(e.toLowerCase()));
  const members = new Map();
  for (const t of tickets) {
    const r = root(t.email), lo = t.email.toLowerCase();
    if (!members.has(r)) members.set(r, new Map());
    members.get(r).set(lo, (members.get(r).get(lo) || 0) + 1);
  }
  // show each group under the spelling its tickets actually use most
  const display = new Map();
  for (const [r, cnt] of members) {
    let best = null;
    for (const [a, n] of cnt) {
      if (alias(a) !== r) continue;
      if (best === null || n > cnt.get(best) || (n === cnt.get(best) && a === r && best !== r)) best = a;
    }
    display.set(r, best === null ? r : best);
  }
  // kind: "" (as written), "alias" (same inbox) or "typo"; match: the address it matches
  const describe = (e) => {
    const lo = e.toLowerCase(), d = display.get(root(e));
    if (lo === d) return { kind: "", match: "", note: "" };
    if (alias(lo) === alias(d)) return { kind: "alias", match: d, note: `Same inbox as ${d}` };
    return { kind: "typo", match: d, note: `Likely typo of ${d}` };
  };

  const groupSize = new Map();
  for (const t of tickets) {
    const r = root(t.email);
    groupSize.set(r, (groupSize.get(r) || 0) + 1);
  }
  const tid = (s) => (/^\d+$/.test(s) ? Number(s) : 0);

  const dupes = tickets
    .filter((t) => groupSize.get(root(t.email)) > 1)
    .map((t) => ({ ...t, group: display.get(root(t.email)), ...describe(t.email) }))
    .sort((x, y) => cmp(x.group, y.group) || (x.kind ? 1 : 0) - (y.kind ? 1 : 0) || tid(x.id) - tid(y.id));

  const lone = tickets
    .filter((t) => groupSize.get(root(t.email)) === 1 && describe(t.email).kind === "typo")
    .map((t) => ({ ...t, ...describe(t.email) }));

  const outRows = [hasAgent ? ["Ticket ID", "Agent", "Email", "Note"] : ["Ticket ID", "Email", "Note"]];
  for (const t of dupes) outRows.push(hasAgent ? [t.id, t.agent, t.email, t.note] : [t.id, t.email, t.note]);

  return {
    rowCount, hasAgent, dupes, lone,
    groups: new Set(dupes.map((t) => t.group)).size,
    typoCount: dupes.filter((t) => t.kind === "typo").length,
    aliasCount: dupes.filter((t) => t.kind === "alias").length,
    csv: toCSV(outRows),
    // every original column, same rows and order, with the note added at the end
    fullCsv: toCSV([[...header, header.includes("Note") ? "Duplicate Note" : "Note"], ...dupes.map((t) => [...t.raw, t.note])]),
  };
}

if (typeof module !== "undefined") module.exports = { findDupes, parseCSV, toCSV, lev };
