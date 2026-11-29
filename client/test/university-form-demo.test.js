const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../..");
const page = fs.readFileSync(path.join(root, "client/university-form-demo.html"), "utf8");
const script = fs.readFileSync(path.join(root, "client/university-form-evidence.js"), "utf8") + "\n" + page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, "demo page has its script");

class Element {
  constructor() { this.value = ""; this.hidden = false; this.innerHTML = ""; this.listeners = {}; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  dispatch(type) { this.listeners[type]?.({ target: this }); }
}
function boot() {
  const elements = Object.fromEntries(["university-select", "variant-select", "preview", "variant-wrapper", "kyambogo-variant", "print-button"].map((id) => [id, new Element()]));
  let prints = 0;
  vm.runInNewContext(script, { document: { getElementById: (id) => elements[id] }, window: { print: () => prints++ } });
  return { elements, printed: () => prints };
}
function select(elements, university, variant = "undergraduate") {
  elements["university-select"].value = university;
  elements["variant-select"].value = variant;
  elements["university-select"].dispatch("change");
  return elements.preview.innerHTML;
}
function offices(html) { return [...html.matchAll(/<ul class="offices">([\s\S]*?)<\/ul>/g)][0]?.[1] || ""; }

 test("all ten universities are selectable and both entry pages link the demo", () => {
  const selectHtml = page.match(/<select id="university-select">([\s\S]*?)<\/select>/)[1];
  const options = [...selectHtml.matchAll(/<option value="([^"]*)">([^<]+)<\/option>/g)].map((m) => [m[1], m[2]]).filter(([value]) => value);
  assert.deepEqual(options.map(([value]) => value), ["makerere", "must", "kyambogo", "gulu", "busitema", "muni", "kabale", "lira", "soroti", "mmu"]);
  assert.match(fs.readFileSync(path.join(root, "client/index.html"), "utf8"), /href="university-form-demo\.html"/);
  assert.match(fs.readFileSync(path.join(root, "client/student.html"), "utf8"), /href="university-form-demo\.html"/);
});

test("Makerere fields, offices and explicit no-order note are source-based and optional", () => {
  const { elements } = boot();
  const html = select(elements, "makerere");
  for (const label of ["Surname", "Other names", "Registration number and student number", "Withdrawals / repeat semesters", "Foreign languages"]) assert.ok(html.includes(label));
  assert.match(offices(html), /University Librarian/);
  assert.match(offices(html), /Bursar/);
  assert.match(html, /in no particular order/);
  assert.match(html, /two passport photos/);
  assert.doesNotMatch(html, /<input[^>]*\brequired\b/i);
  assert.match(html, /mak\.ac\.ug/);
});

test("Busitema and Muni offices, fields and ordering caveats render", () => {
  const { elements } = boot();
  let html = select(elements, "busitema");
  for (const office of ["Head of Department", "Dean of Faculty", "Finance", "University Library", "Dean of Students", "Academic Registrar"]) assert.ok(offices(html).includes(office));
  assert.match(html, /no order is inferred/);
  assert.match(html, /Registration number/);
  html = select(elements, "muni");
  for (const office of ["Guild President", "Head of Security", "Head of Health Unit", "Head of Computer Laboratory", "Head of ICT", "Academic Head of Department", "Faculty Dean", "Director, Graduate Training", "University Librarian", "Dean of Students", "University Bursar / Accounts", "Academic Registrar"]) assert.ok(offices(html).includes(office));
  assert.match(html, /Academic Registrar is last/);
  assert.match(html, /November 2026/);
  assert.match(html, /signature capture is omitted/i);
  assert.doesNotMatch(html, /<input[^>]*type="file"/i);
  assert.doesNotMatch(html, /<input[^>]*signature/i);
});

test("Gulu undergraduate and graduate variants differ only by source-backed department office", () => {
  const { elements } = boot();
  let html = select(elements, "gulu", "undergraduate");
  assert.equal(elements["variant-wrapper"].hidden, false);
  assert.match(html, /Undergraduates/);
  assert.doesNotMatch(offices(html), /Head of Academic Department/);
  assert.match(html, /Transcript Office after all clearances are complete/);
  html = select(elements, "gulu", "graduate");
  assert.match(offices(html), /Head of Academic Department/);
  assert.match(html, /Graduate Students/);
  assert.match(html, /Transcript Office/);
});

test("Kyambogo is graduate-only with its triplicate instruction", () => {
  const { elements } = boot();
  const html = select(elements, "kyambogo");
  assert.equal(elements["kyambogo-variant"].hidden, false);
  assert.match(html, /graduate clearance form example only/);
  assert.match(html, /triplicate/);
  for (const office of ["Head of Department", "Faculty / School Dean", "Library", "Hall Warden", "Games Tutor / Store Man", "Dean of Students", "Bursar", "Directorate of Research and Graduate Training"]) assert.ok(offices(html).includes(office));
  assert.match(html, /no undergraduate form/);
  assert.equal(elements["variant-wrapper"].hidden, true, "Kyambogo has no undergraduate/graduate selector");
  assert.doesNotMatch(script, /kyambogoUndergraduate/);
});

test("five unavailable forms show limited evidence, no invented fields or offices", () => {
  const { elements } = boot();
  for (const [key, expected] of [["must", "Transcript Office"], ["kabale", "Custodian"], ["lira", "9 November 2026"], ["soroti", "outstanding fees"], ["mmu", "graduation eligibility"]]) {
    const html = select(elements, key);
    assert.match(html, /Actual form unavailable/);
    assert.ok(html.includes(expected), `${key} includes only its cited guidance`);
    assert.match(html, /No fillable form, field list, office list or clearance sequence/);
    assert.doesNotMatch(html, /<input|<ul class="offices">/);
    assert.match(html, /https:\/\//);
  }
});

test("demo is local and print-only, with no persistence/API/form submission; print button works", () => {
  const { elements, printed } = boot();
  assert.doesNotMatch(script, /fetch\s*\(|localStorage|sessionStorage|XMLHttpRequest|FormData/);
  assert.doesNotMatch(page, /<form\\b|type="file"|<label[^>]*>[^<]*signature/i);
  elements["print-button"].dispatch("click");
  assert.equal(printed(), 1);
  assert.match(page, /@media print/);
  assert.match(page, /NOT OFFICIAL/);
  const changedServerFiles = require("child_process").execFileSync("git", ["diff", "--name-only", "--", "server"], { cwd: root, encoding: "utf8" });
  assert.equal(changedServerFiles.trim(), "", "backend files remain unchanged");
});
