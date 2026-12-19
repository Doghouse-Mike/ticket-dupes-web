// Page wiring for dupes.js. Customer data only ever goes into textContent (never HTML).
const $ = (id) => document.getElementById(id);
const dropzone = $("dropzone");
const fileInput = $("fileInput");
let lastResult = null;
let lastName = "";

dropzone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) handle(fileInput.files[0]);
  fileInput.value = "";
});
["dragenter", "dragover"].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("drag"); }));
dropzone.addEventListener("drop", (e) => {
  const f = e.dataTransfer.files[0];
  if (f) handle(f);
});
// Dropping a file anywhere else on the page shouldn't navigate away to it.
["dragover", "drop"].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));

function showError(msg) {
  $("error").textContent = msg;
  $("error").hidden = false;
  $("results").hidden = true;
  $("loneBlock").hidden = true;
}

async function handle(file) {
  $("error").hidden = true;
  if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
    return showError(`${file.name} isn't a CSV file. Export the tickets as CSV and try again.`);
  }
  let result;
  try {
    result = findDupes(await file.text());
  } catch (err) {
    return showError(err.message);
  }
  lastResult = result;
  lastName = file.name.replace(/\.csv$/i, "") + "-duplicates";
  render(file.name, result);
}

function fillTable(table, headers, rows) {
  table.textContent = "";
  const head = table.createTHead().insertRow();
  for (const h of headers) {
    const th = document.createElement("th");
    th.textContent = h;
    head.appendChild(th);
  }
  const body = table.createTBody();
  for (const { cells, cls } of rows) {
    const tr = body.insertRow();
    if (cls) tr.className = cls;
    for (const c of cells) {
      const td = tr.insertCell();
      td.textContent = c.text;
      if (c.cls) td.className = c.cls;
    }
  }
}

function render(name, r) {
  $("fileName").textContent = name;
  $("sTickets").textContent = r.dupes.length;
  $("sGroups").textContent = r.groups;
  $("sTypos").textContent = r.typoCount;
  $("scanned").textContent = `Checked ${r.rowCount} tickets.`;
  $("noAgent").hidden = r.hasAgent;
  $("downloads").hidden = r.dupes.length === 0;
  $("downloadNote").hidden = r.dupes.length === 0;
  $("tableBlock").hidden = r.dupes.length === 0;
  if (r.dupes.length === 0) $("scanned").textContent += " No two tickets share an email.";
  if (r.aliasCount) $("scanned").textContent += ` ${r.aliasCount} more matched because gmail.com and googlemail.com are the same inbox.`;

  const headers = r.hasAgent ? ["Ticket ID", "Agent", "Email", "Note"] : ["Ticket ID", "Email", "Note"];
  let band = false, prev = null;
  const rows = r.dupes.map((t) => {
    if (t.group !== prev) { band = !band; prev = t.group; }
    const cells = [{ text: t.id, cls: "num" }];
    if (r.hasAgent) cells.push({ text: t.agent });
    cells.push({ text: t.email }, { text: t.note, cls: t.kind === "typo" ? "typo" : "" });
    return { cells, cls: t.kind === "typo" ? "typo" : band ? "band" : "" };
  });
  fillTable($("dupeTable"), headers, rows);

  $("loneBlock").hidden = r.lone.length === 0;
  $("loneSummary").textContent = `${r.lone.length} more email${r.lone.length === 1 ? "" : "s"} with a likely typo`;
  fillTable($("loneTable"), r.hasAgent ? ["Ticket ID", "Agent", "Email", "Probably meant"] : ["Ticket ID", "Email", "Probably meant"],
    r.lone.map((t) => ({
      cells: [{ text: t.id, cls: "num" }, ...(r.hasAgent ? [{ text: t.agent }] : []), { text: t.email }, { text: t.match, cls: "typo" }],
    })));
  $("results").hidden = false;
}

function save(text, name) {
  // BOM so Excel opens it as UTF-8 (agent names with accents etc.)
  const blob = new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("download").addEventListener("click", () => lastResult && save(lastResult.csv, lastName + ".csv"));
$("downloadFull").addEventListener("click", () => lastResult && save(lastResult.fullCsv, lastName + "-full.csv"));
