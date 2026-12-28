const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const context = {
    module: { exports: {} },
    require(name) {
        assert.equal(name, "obsidian");
        return {
            FuzzySuggestModal: class {},
            Modal: class {},
            Plugin: class {},
            getLanguage: () => "es",
            getFrontMatterInfo(text) {
                const frontmatter = text.match(/^---\n[\s\S]*?\n---\n?/);
                return { contentStart: frontmatter?.[0].length || 0 };
            },
        };
    },
};
vm.runInNewContext(`${source}\nmodule.exports = { parseNote, addRow, changeMode, changeRow, formatRow, appendTable, readingEntries };`, context);
const { parseNote, addRow, changeMode, changeRow, formatRow, appendTable, readingEntries } = context.module.exports;

const noteText = [
    "---", "cssclasses: [gptabla]", "---", "", "## Pendientes", "",
    "- [x] ![[taza.webp|88]] **Taza.** Cerámica.", "- [ ] **Libro.**", "", "## Referencias", "",
    "<!-- gptabla:plain -->", "", "- **Manual.** Una guía.", "- Otra viñeta.", "",
].join("\r\n");

test("recognizes existing checklists and plain tables in the same note", () => {
    const note = parseNote(noteText);
    const [, checklist, plain] = note.sections;
    assert.equal(checklist.mode, "checklist");
    assert.equal(checklist.rows.length, 2);
    assert.equal(checklist.rows[0].checked, true);
    assert.equal(checklist.rows[0].image, "taza.webp|88");
    assert.equal(plain.mode, "plain");
    assert.equal(plain.rows.length, 1);
    assert.equal(plain.rows[0].title, "Manual.");
});

test("converting a table preserves images, other sections, line endings and check states", () => {
    const original = parseNote(noteText);
    const without = changeMode(parseNote(noteText), original, original.sections[1]);
    assert.match(without, /- !\[\[taza\.webp\|88\]\] \*\*Taza\.\*\* Cerámica\. <!-- gptabla:checked -->\r\n- \*\*Libro\.\*\*/);
    assert.equal(without.slice(without.indexOf("## Referencias")), noteText.slice(noteText.indexOf("## Referencias")));
    const plain = parseNote(without);
    const withChecks = changeMode(parseNote(without), plain, plain.sections[1]);
    assert.match(withChecks, /- \[x\] !\[\[taza\.webp\|88\]\] \*\*Taza\.\*\* Cerámica\.\r\n- \[ \] \*\*Libro\.\*\*/);
    assert.doesNotMatch(withChecks, /gptabla:checked/);
    assert.doesNotMatch(withChecks.replaceAll("\r\n", ""), /\n/);
});

test("creates a plain table, adds and edits a row, and preserves existing text", () => {
    const base = "## Texto\n\nUna línea con salto explícito.  \n";
    const created = appendTable(parseNote(base), "Catálogo", "plain");
    assert.ok(created.startsWith(base));
    const note = parseNote(created);
    const table = note.sections.at(-1);
    const added = addRow(parseNote(created), note, table,
        formatRow({ title: "Modelo", text: "Notas\n- del modelo", image: "carpeta/foto.png|88", checked: false }, table.mode));
    assert.match(added, /<!-- gptabla:plain -->\n\n- !\[\[carpeta\/foto.png\|88\]\] \*\*Modelo\*\* Notas\n\t- del modelo/);
    const current = parseNote(added);
    const row = current.sections.at(-1).rows[0];
    const edited = changeRow(parseNote(added), current, row,
        formatRow({ title: "Otro modelo", text: "", image: "", checked: false }, table.mode));
    assert.match(edited, /- \*\*Otro modelo\*\*/);
    assert.doesNotMatch(edited, /carpeta\/foto.png|del modelo/);
});

test("keeps the vault separator and ignores rows inside code examples", () => {
    const text = "---\ncssclasses: [gptabla]\n---\n-----\n\n- [ ] **A.**\n\n```markdown\n- **Ejemplo.**\n```\n";
    const original = parseNote(text);
    const changed = changeMode(parseNote(text), original, original.sections[0]);
    assert.match(changed, /---\n-----\n+<!-- gptabla:plain -->/);
    assert.match(changed, /```markdown\n- \*\*Ejemplo\.\*\*\n```/);
    const existing = parseNote("-----\n\n## Tabla 1\n\n- [ ] **A.**\n");
    assert.match(appendTable(existing, "Tabla 2", "plain"), /-----\n\n## Tabla 2/);
});

test("rejects stale mode changes and does not adopt unrelated bold bullets", () => {
    const text = "## Tabla\n\n- [ ] **A.**\n- **Viñeta de otro tipo.**\n";
    const original = parseNote(text);
    assert.throws(() => changeMode(parseNote(text), original, original.sections[1]), /filas del otro modo/);
    const originalText = "## Tabla\n\n- [ ] **A.**\n";
    const checklist = parseNote(originalText);
    const changed = changeMode(parseNote(originalText), checklist, checklist.sections[1]);
    const plain = parseNote(changed);
    assert.throws(() => changeMode(plain, checklist, checklist.sections[1]), /modo.*cambiado/);
    assert.throws(() => addRow(plain, checklist, checklist.sections[1], ["- [ ] **B.**"]), /modo.*cambiado/);
});

test("matches normal list items to their source rows without data-line attributes", () => {
    const text = "## Referencias\n\n<!-- gptabla:plain -->\n\n- **Una.**\n  - Inciso\n- Viñeta normal\n- **Dos.**\n";
    const items = Array.from({ length: 3 }, () => ({
        matches: (tag) => tag === "li", classList: { contains: () => false }, dataset: {}, querySelector: () => null,
    }));
    const entries = readingEntries({ children: items }, { lineStart: 4, lineEnd: 7 }, parseNote(text));
    assert.equal(entries.length, 2);
    assert.equal(entries[0].row.title, "Una.");
    assert.equal(entries[1].row.title, "Dos.");
    assert.equal(entries[1].li, items[2]);
});

const nested = "## Tabla\n\n- [ ] **A.** Texto\n  - Uno\n    - Dos\n\n  Párrafo.\n- [ ] **B.**\n\nFinal.\n";

test("keeps nested Markdown when a row is saved without changes or converted", () => {
    const note = parseNote(nested);
    const [a, b] = note.sections[1].rows;
    assert.equal(a.text, "Texto\n- Uno\n  - Dos\n\nPárrafo.");
    assert.equal(b.children.length, 0);
    assert.equal(changeRow(parseNote(nested), note, a, formatRow(a, "checklist", a)), nested);
    const plain = changeMode(parseNote(nested), note, note.sections[1]);
    assert.match(plain, /- \*\*A\.\*\* Texto\n {2}- Uno\n {4}- Dos\n\n {2}Párrafo\.\n- \*\*B\.\*\*/);
});

test("edits and deletes nested content together with its row", () => {
    const note = parseNote(nested);
    const [a] = note.sections[1].rows;
    const edited = changeRow(parseNote(nested), note, a, formatRow({ ...a, text: "- Solo lista" }, "checklist", a));
    assert.match(edited, /- \[ \] \*\*A\.\*\*\n {2}- Solo lista\n- \[ \] \*\*B\.\*\*/);
    assert.equal(changeRow(parseNote(nested), note, a, null), "## Tabla\n\n- [ ] **B.**\n\nFinal.\n");
    const changedElsewhere = parseNote(nested.replace("Dos", "Tres"));
    assert.throws(() => changeRow(changedElsewhere, note, a, null), /ha cambiado/);
});

test("adds an entry to the list whose button was used", () => {
    const text = "## Tabla\n\n- [ ] **A.**\n\nTexto\n\n- [ ] **B.**\n";
    const note = parseNote(text);
    const section = note.sections[1];
    const added = addRow(parseNote(text), note, section, ["- [ ] **C.**"], section.rows[1]);
    assert.match(added, /Texto\n\n- \[ \] \*\*C\.\*\*\n- \[ \] \*\*B\.\*\*/);
});
