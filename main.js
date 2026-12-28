"use strict";

const {
    FuzzySuggestModal, MarkdownRenderChild, MarkdownView, Modal, Notice, Plugin,
    getFrontMatterInfo, setIcon,
} = require("obsidian");

const CHECKLIST_ROW = /^- \[([ xX])\][ \t]+(.*)$/;
const ROW_CONTENT = /^(?:!\[\[([^\]]+)\]\][ \t]+)?\*\*(.+?)\*\*(?:[ \t]+(.*))?$/;
const MODE_MARKER = /^<!-- gptabla:(checklist|plain) -->$/;
const CHECKED_MARKER = " <!-- gptabla:checked -->";
const IMAGE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i;

function classes(value) {
    if (Array.isArray(value)) return value;
    return typeof value === "string" ? value.split(/[\s,]+/).filter(Boolean) : [];
}

function enabled(frontmatter) {
    return classes(frontmatter?.cssclasses).concat(classes(frontmatter?.cssclass)).includes("gptabla");
}

function rowAt(lines, index, mode) {
    const raw = lines[index];
    const task = raw.match(CHECKLIST_ROW);
    const plain = mode === "plain" && !task && raw.startsWith("- ");
    if (!plain && (mode !== "checklist" || !task)) return null;
    const savedCheck = plain && raw.endsWith(CHECKED_MARKER);
    const content = plain ? raw.slice(2, savedCheck ? -CHECKED_MARKER.length : undefined) : task[2];
    const match = content.match(ROW_CONTENT);
    if (!match) return null;
    return { index, raw, content, checked: plain ? savedCheck : task[1] !== " ", image: match[1] || "", title: match[2], description: match[3] || "" };
}

function sectionAt(lines, index, label, start = index + 1) {
    const raw = lines[index] || "";
    if (index < 0 && /^(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[start] || "")) start++;
    let first = start;
    while (first < lines.length && !lines[first].trim()) first++;
    const match = lines[first]?.match(MODE_MARKER);
    return { index, raw, label, start, mode: match?.[1] || "checklist", marker: match ? first : null, rows: [], hasOtherRows: false };
}

function parseNote(text) {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    const lf = lines.join("\n");
    const intro = lf.slice(0, getFrontMatterInfo(lf).contentStart).split("\n").length - 1;
    const sections = [sectionAt(lines, -1, "Sin sección", intro)];
    let fence = "";

    for (let index = intro; index < lines.length; index++) {
        const line = lines[index];
        const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
        if (marker) {
            if (!fence) fence = marker[1];
            else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = "";
            continue;
        }
        if (fence) continue;
        const heading = line.match(/^ {0,3}#{1,6}[ \t]+(.+?)\s*$/);
        if (heading) {
            sections.push(sectionAt(lines, index, heading[1].replace(/\s+#+$/, "")));
            continue;
        }
        const section = sections.at(-1);
        const row = rowAt(lines, index, section.mode);
        if (row) section.rows.push(row);
        else if (!section.hasOtherRows) section.hasOtherRows = Boolean(rowAt(lines, index, otherMode(section.mode)));
    }
    return { text, eol, lines, sections, fence };
}

function locate(current, original, item, candidates) {
    if (current.text === original.text) return item.index;
    const matches = (note) => candidates(note).filter((candidate) => candidate.raw === item.raw);
    const currentMatches = matches(current);
    if (currentMatches.length === 1 && matches(original).length === 1) return currentMatches[0].index;
    throw new Error("La entrada o la sección ha cambiado. Cierra el formulario y vuelve a abrirlo.");
}

function rows(note) {
    return note.sections.flatMap((section) => section.rows);
}

function addRow(current, original, section, line) {
    const index = locate(current, original, section, (note) => note.sections);
    const target = current.sections.find((candidate) => candidate.index === index);
    if (target.mode !== section.mode) throw new Error("El modo de la tabla ha cambiado. Vuelve a abrir el formulario.");
    const first = target.rows[0];
    if (first) {
        current.lines.splice(first.index, 0, line);
    } else {
        let start = target.marker === null ? target.start : target.marker + 1;
        while (start < current.lines.length - 1 && !current.lines[start].trim()) start++;
        if (index < 0 && /^(-{3,}|\*{3,}|_{3,})\s*$/.test(current.lines[start] || "")) start++;
        const before = current.lines[start - 1]?.trim() ? [""] : [];
        const after = current.lines[start] === "" ? [] : [""];
        current.lines.splice(start, 0, ...before, line, ...after);
    }
    return current.lines.join(current.eol);
}

function formatContent(content, checked, mode) {
    if (mode === "plain") return `- ${content}${checked ? CHECKED_MARKER : ""}`;
    return `- [${checked ? "x" : " "}] ${content}`;
}

function otherMode(mode) {
    return mode === "plain" ? "checklist" : "plain";
}

function changeMode(current, original, section) {
    const index = locate(current, original, section, (note) => note.sections);
    const target = current.sections.find((candidate) => candidate.index === index);
    if (target.mode !== section.mode) throw new Error("El modo de la tabla ya ha cambiado. Vuelve a abrir la nota.");
    if (target.hasOtherRows) throw new Error("La sección ya tiene filas del otro modo. Muévelas a otro encabezado antes de cambiar la tabla.");
    const mode = otherMode(target.mode);
    for (const row of target.rows) current.lines[row.index] = formatContent(row.content, row.checked, mode);
    const marker = `<!-- gptabla:${mode} -->`;
    if (target.marker === null) current.lines.splice(target.start, 0, "", marker, "");
    else current.lines[target.marker] = marker;
    return current.lines.join(current.eol);
}

function appendTable(note, title, mode) {
    if (note.fence) throw new Error("Cierra el último bloque de código antes de crear la tabla.");
    const separator = note.eol.repeat(2);
    const gap = !note.text || note.text.endsWith(separator) ? "" : note.text.endsWith(note.eol) ? note.eol : separator;
    const usesHeadingRule = note.sections.some(({ index }) => note.lines[index - 2] === "-----" && note.lines[index - 1] === "");
    const rule = usesHeadingRule ? `-----${separator}` : "";
    return `${note.text}${gap}${rule}## ${title}${separator}<!-- gptabla:${mode} -->${note.eol}`;
}

function changeRow(current, original, row, line) {
    const index = locate(current, original, row, rows);
    if (line === null) {
        const nextContent = current.lines.slice(index + 1).find((candidate) => candidate.trim());
        if (nextContent && /^(?: {2,}|\t)/.test(nextContent)) {
            throw new Error("Esta entrada tiene contenido indentado debajo. Elimínala desde el editor para revisar ese contenido.");
        }
        current.lines.splice(index, 1);
    } else {
        current.lines[index] = line;
    }
    return current.lines.join(current.eol);
}

function formatRow(draft, mode) {
    const title = draft.title.trim();
    if (!title || title.includes("**")) throw new Error("Escribe un título sin asteriscos dobles.");
    const description = draft.description.trim().replace(/\s*\r?\n\s*/g, " ");
    const image = draft.image ? `![[${draft.image}]] ` : "";
    const content = `${image}**${title}**${description ? ` ${description}` : ""}`;
    return formatContent(content, draft.checked, mode);
}

function imageLink(file) {
    if (/[\[\]|#^\r\n]/.test(file.path)) throw new Error("El nombre de la imagen contiene caracteres incompatibles con un enlace de Obsidian.");
    return `${file.path}|88`;
}

function readingEntries(list, info, note) {
    const items = Array.from(list.children).filter((child) => child.matches("li"));
    const knownRows = new Map(rows(note).map((row) => [row.index, row]));
    const lineNumbers = [];
    for (let index = info.lineStart; index <= info.lineEnd; index++) {
        if (/^[-+*][ \t]+/.test(note.lines[index] || "")) lineNumbers.push(index);
    }
    const matchByOrder = lineNumbers.length === items.length;
    return items.flatMap((li, index) => {
        const offset = Number(li.dataset.line ?? li.querySelector(":scope > .task-list-item-checkbox")?.dataset.line);
        const line = Number.isInteger(offset) && offset >= 0 ? info.lineStart + offset : undefined;
        const row = knownRows.get(matchByOrder ? lineNumbers[index] : line);
        return row && CHECKLIST_ROW.test(row.raw) === li.classList.contains("task-list-item") ? [{ li, row }] : [];
    });
}

class Picker extends FuzzySuggestModal {
    constructor(app, items, label, onChoose) {
        super(app);
        this.items = items;
        this.label = label;
        this.onChoose = onChoose;
    }
    getItems() { return this.items; }
    getItemText(item) { return this.label(item); }
    onChooseItem(item) { this.onChoose(item); }
}

class TableForm extends Modal {
    constructor(plugin, file) {
        super(plugin.app);
        this.plugin = plugin;
        this.file = file;
    }

    onOpen() {
        this.setTitle("Nueva tabla");
        const form = this.contentEl.createEl("form", { cls: "gptabla-form" });
        const title = form.createEl("label", { text: "Título" }).createEl("input", { type: "text" });
        title.required = true;
        const mode = form.createEl("label", { text: "Casillas" }).createEl("select", { cls: "dropdown" });
        mode.createEl("option", { text: "Con casillas", attr: { value: "checklist" } });
        mode.createEl("option", { text: "Sin casillas", attr: { value: "plain" } });
        const error = form.createEl("p", { cls: "gptabla-error", attr: { role: "alert" } });
        const actions = form.createDiv({ cls: "gptabla-actions gptabla-form-footer" });
        const cancel = actions.createEl("button", { type: "button", text: "Cancelar" });
        const create = actions.createEl("button", { type: "submit", text: "Crear tabla", cls: "mod-cta" });
        cancel.onclick = () => this.close();
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (create.disabled) return;
            if (!title.value.trim()) {
                error.textContent = "Escribe el título de la tabla.";
                return;
            }
            create.disabled = true;
            cancel.disabled = true;
            try {
                let updated;
                await this.plugin.updateNote(this.file, (text) => {
                    updated = appendTable(parseNote(text), title.value.trim(), mode.value);
                    return updated;
                });
                this.close();
                const note = parseNote(updated);
                new EntryForm(this.plugin, this.file, note, { section: note.sections.at(-1) }).open();
            } catch (failure) {
                error.textContent = failure.message || "No se pudo crear la tabla.";
            } finally {
                create.disabled = false;
                cancel.disabled = false;
            }
        };
    }

    onClose() { this.contentEl.empty(); }
}

class EntryForm extends Modal {
    constructor(plugin, file, note, { row, section, copy = false } = {}) {
        super(plugin.app);
        this.plugin = plugin;
        this.file = file;
        this.note = note;
        this.row = copy ? null : row;
        this.defaultSection = section ?? note.sections.find((item) => item.rows.includes(row));
        this.image = row?.image || "";
        this.title = row?.title || "";
        this.description = row?.description || "";
        this.checked = !copy && Boolean(row?.checked);
        this.busy = false;
    }

    onOpen() {
        this.modalEl.addClass("gptabla-modal");
        this.setTitle(this.row ? "Editar entrada" : "Nueva entrada");
        const form = this.contentEl.createEl("form", { cls: "gptabla-form" });

        if (!this.row) {
            const label = form.createEl("label", { text: "Sección" });
            const select = label.createEl("select", { cls: "dropdown" });
            const sections = this.note.sections.filter((section) => section.index >= 0 || section.rows.length || section.marker !== null || this.note.sections.length === 1);
            for (const section of sections) {
                select.createEl("option", { text: section.label, attr: { value: String(section.index) } });
            }
            if (sections.includes(this.defaultSection)) select.value = String(this.defaultSection.index);
            this.sectionSelect = select;
        }

        const title = form.createEl("label", { text: "Título" }).createEl("input", { type: "text" });
        title.value = this.title;
        title.required = true;
        const description = form.createEl("label", { text: "Explicación" }).createEl("textarea");
        description.value = this.description;
        description.rows = 3;

        const photo = form.createDiv({ cls: "gptabla-photo" });
        this.imageCaption = photo.createEl("span", { cls: "gptabla-image-caption" });
        const photoActions = photo.createDiv({ cls: "gptabla-actions" });
        const files = photo.createEl("input", { type: "file", cls: "gptabla-file-input", attr: { accept: "image/*" } });
        files.hidden = true;
        const choose = photoActions.createEl("button", { type: "button", text: "Imagen de la bóveda" });
        choose.onclick = () => this.pickImage();
        const upload = photoActions.createEl("button", { type: "button", text: "Subir imagen" });
        upload.onclick = () => files.click();
        files.onchange = () => {
            const file = files.files?.[0];
            if (!file) return;
            if (!IMAGE.test(file.name)) {
                this.showError("Elige una imagen PNG, JPG, WebP, GIF, AVIF, BMP o SVG.");
                files.value = "";
                return;
            }
            this.pendingImage = file;
            this.showError("");
            this.updateImage();
        };
        const clear = photoActions.createEl("button", { type: "button", text: "Quitar imagen" });
        clear.onclick = () => {
            this.image = "";
            this.pendingImage = null;
            files.value = "";
            this.updateImage();
        };
        this.updateImage();

        const checklist = form.createEl("label", { cls: "gptabla-check" });
        const checked = checklist.createEl("input", { type: "checkbox" });
        checked.checked = this.checked;
        checklist.createSpan({ text: "Marcada" });
        const syncMode = () => {
            const section = this.selectedSection();
            checklist.hidden = section.mode === "plain";
        };
        if (this.sectionSelect) this.sectionSelect.onchange = syncMode;
        syncMode();
        this.errorEl = form.createEl("p", { cls: "gptabla-error", attr: { role: "alert" } });
        const actions = form.createDiv({ cls: "gptabla-actions gptabla-form-footer" });
        if (this.row) {
            const duplicate = actions.createEl("button", { type: "button", text: "Duplicar" });
            duplicate.onclick = () => {
                this.close();
                new EntryForm(this.plugin, this.file, this.note, { row: this.row, section: this.defaultSection, copy: true }).open();
            };
            const remove = actions.createEl("button", { type: "button", text: "Eliminar…" });
            remove.onclick = () => this.confirmRemove(remove, actions);
        }
        const cancel = actions.createEl("button", { type: "button", text: "Cancelar" });
        cancel.onclick = () => this.close();
        actions.createEl("button", { type: "submit", text: "Guardar", cls: "mod-cta" });
        form.onsubmit = (event) => {
            event.preventDefault();
            this.commit(form, { title: title.value, description: description.value, checked: checked.checked });
        };
        this.form = form;
    }

    selectedSection() {
        if (this.row) return this.defaultSection;
        return this.note.sections.find((item) => item.index === Number(this.sectionSelect.value));
    }

    updateImage() {
        this.imageCaption.textContent = this.pendingImage?.name || this.image.split("|")[0] || "Sin imagen";
    }

    pickImage() {
        const options = this.app.vault.getFiles().filter((file) => IMAGE.test(file.name));
        const picker = new Picker(this.app, options, (file) => file.path, (file) => {
            try {
                this.image = imageLink(file);
                this.pendingImage = null;
                this.updateImage();
                this.showError("");
            } catch (error) {
                this.showError(error.message);
            }
        });
        picker.setPlaceholder("Buscar una imagen…");
        picker.open();
    }

    confirmRemove(button, actions) {
        if (this.busy) return;
        button.disabled = true;
        const confirm = actions.createEl("button", { type: "button", text: "Confirmar eliminación", cls: "mod-warning" });
        confirm.onclick = () => this.commit(this.form, null);
    }

    showError(message) {
        this.errorEl.textContent = message;
    }

    async commit(form, draft) {
        if (this.busy) return;
        this.busy = true;
        const buttons = Array.from(form.querySelectorAll("button:not(:disabled)"));
        for (const button of buttons) button.disabled = true;
        this.showError("");
        try {
            const section = this.selectedSection();
            const format = () => formatRow({ ...draft, image: this.image }, section.mode);
            const edit = (text, line) => this.row
                ? changeRow(parseNote(text), this.note, this.row, line)
                : addRow(parseNote(text), this.note, section, line);
            let line = draft && format();
            if (draft && this.pendingImage) {
                edit(await this.plugin.noteText(this.file), line);
                const safeName = this.pendingImage.name.replace(/[\[\]|#^\r\n]/g, "-");
                const path = await this.app.fileManager.getAvailablePathForAttachment(safeName, this.file.path);
                const image = imageLink({ path });
                await this.app.vault.createBinary(path, await this.pendingImage.arrayBuffer());
                this.image = image;
                this.pendingImage = null;
                this.updateImage();
                line = format();
            }
            await this.plugin.updateNote(this.file, (text) => edit(text, line));
            this.close();
        } catch (error) {
            this.showError(error.message || "No se pudo guardar la entrada.");
        } finally {
            this.busy = false;
            for (const button of buttons) button.disabled = false;
        }
    }

    onClose() { this.contentEl.empty(); }
}

module.exports = class Gptabla extends Plugin {
    onload() {
        this.command("add-entry", "Nueva entrada", "list-plus", true, (file) => this.openNew(file));
        this.command("edit-entry", "Editar entrada", "pencil", true, (file) => this.chooseEntry(file));
        this.command("add-table", "Nueva tabla", "list", true, (file) => new TableForm(this, file).open());
        this.command("toggle-checks", "Cambiar casillas de una tabla", "list-checks", true, (file) => this.chooseTable(file));
        this.command("enable-note", "Activar gptabla en esta nota", "list-checks", false, (file) => this.enableNote(file));
        this.addRibbonIcon("list-plus", "Gptabla: nueva entrada", () => {
            const file = this.app.workspace.getActiveFile();
            if (this.isEnabled(file)) this.run(() => this.openNew(file));
            else new Notice("Abre una nota con gptabla o usa «Activar gptabla en esta nota».");
        });
        this.registerMarkdownPostProcessor((el, context) => this.addReadingActions(el, context), 100);
    }

    command(id, name, icon, requireEnabled, action) {
        this.addCommand({ id, name, icon, checkCallback: (checking) => {
            const file = this.app.workspace.getActiveFile();
            if (file?.extension !== "md" || this.isEnabled(file) !== requireEnabled) return false;
            if (!checking) this.run(() => action(file));
            return true;
        } });
    }

    isEnabled(file) {
        return file?.extension === "md" && enabled(this.app.metadataCache.getFileCache(file)?.frontmatter);
    }

    async run(action) {
        try { await action(); }
        catch (error) { new Notice(error.message || "No se pudo completar la acción de gptabla."); }
    }

    enableNote(file) {
        return this.app.fileManager.processFrontMatter(file, (frontmatter) => {
            if (!enabled(frontmatter)) frontmatter.cssclasses = [...classes(frontmatter.cssclasses), "gptabla"];
        });
    }

    sourceEditor(file) {
        const active = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (active?.file === file && active.getMode() === "source") return active.editor;
        const leaf = this.app.workspace.getLeavesOfType("markdown").find(({ view }) =>
            view instanceof MarkdownView && view.file === file && view.getMode() === "source");
        return leaf?.view.editor;
    }

    noteText(file) {
        const editor = this.sourceEditor(file);
        return editor ? Promise.resolve(editor.getValue()) : this.app.vault.cachedRead(file);
    }

    updateNote(file, update) {
        const editor = this.sourceEditor(file);
        if (!editor) return this.app.vault.process(file, update);
        const before = editor.getValue();
        const after = update(before);
        if (before === after) return;
        let start = 0;
        while (start < before.length && start < after.length && before[start] === after[start]) start++;
        let oldEnd = before.length;
        let newEnd = after.length;
        while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
            oldEnd--;
            newEnd--;
        }
        editor.replaceRange(after.slice(start, newEnd), editor.offsetToPos(start), editor.offsetToPos(oldEnd));
    }

    async openNew(file, location) {
        const note = parseNote(location?.text ?? await this.noteText(file));
        const cursor = location?.line ?? this.sourceEditor(file)?.getCursor().line;
        const section = note.sections.findLast((item) => cursor !== undefined && item.index <= cursor);
        new EntryForm(this, file, note, { section }).open();
    }

    async chooseEntry(file) {
        const note = parseNote(await this.noteText(file));
        const options = note.sections.flatMap((section) => section.rows.map((row) => ({ row, section })));
        const current = this.sourceEditor(file)?.getCursor().line;
        const selected = options.find(({ row }) => row.index === current);
        if (selected) {
            new EntryForm(this, file, note, selected).open();
        } else if (options.length) {
            const picker = new Picker(this.app, options, ({ row, section }) => `${row.title} · ${section.label}`,
                (choice) => new EntryForm(this, file, note, choice).open());
            picker.setPlaceholder("Buscar una entrada…");
            picker.open();
        } else {
            new Notice("Esta nota todavía no tiene entradas de gptabla.");
        }
    }

    toggleMode(file, note, section) {
        return this.updateNote(file, (text) => changeMode(parseNote(text), note, section));
    }

    async chooseTable(file) {
        const note = parseNote(await this.noteText(file));
        const tables = note.sections.filter((section) => section.rows.length || section.marker !== null);
        if (!tables.length) {
            new Notice("Esta nota todavía no tiene tablas de Gptabla.");
            return;
        }
        const picker = new Picker(this.app, tables,
            (section) => `${section.label} · ${section.mode === "plain" ? "Añadir casillas" : "Quitar casillas"}`,
            (section) => this.run(() => this.toggleMode(file, note, section)));
        picker.setPlaceholder("Buscar una tabla…");
        picker.open();
    }

    addReadingActions(el, context) {
        const file = this.app.vault.getFileByPath(context.sourcePath);
        if (file?.extension !== "md" || !enabled(context.frontmatter ?? this.app.metadataCache.getFileCache(file)?.frontmatter)) return;
        if (el.closest(".markdown-embed, .popover")) return;
        const lists = el.matches("ul") ? [el] : el.querySelectorAll(":scope > ul");
        for (const list of lists) {
            if (list.classList.contains("gptabla-list")) continue;
            const info = context.getSectionInfo(list);
            if (!info) continue;
            const note = parseNote(info.text);
            const editable = readingEntries(list, info, note);
            if (!editable.length) continue;
            const first = editable[0].row;
            const section = note.sections.find((item) => item.rows.includes(first));
            const lifecycle = new MarkdownRenderChild(el);
            const toolbar = el.ownerDocument.createElement("div");
            toolbar.className = "gptabla-actions gptabla-list-actions";
            const add = toolbar.createEl("button", { type: "button", cls: "gptabla-add" });
            add.createSpan({ cls: "gptabla-button-icon" });
            setIcon(add.firstElementChild, "plus");
            add.createSpan({ text: "Nueva entrada" });
            add.onclick = () => this.run(() => this.openNew(file, { text: note.text, line: first.index }));
            const toggle = toolbar.createEl("button", {
                type: "button", cls: "gptabla-add", text: section.mode === "plain" ? "Añadir casillas" : "Quitar casillas",
            });
            toggle.onclick = () => this.run(async () => {
                toggle.disabled = true;
                try {
                    await this.toggleMode(file, note, section);
                } finally {
                    toggle.disabled = false;
                }
            });
            list.before(toolbar);
            list.classList.add("gptabla-list");
            lifecycle.register(() => { toolbar.remove(); list.classList.remove("gptabla-list"); });

            for (const { li, row: original } of editable) {
                li.classList.add("gptabla-row");
                const edit = li.createEl("button", {
                    type: "button", cls: "gptabla-edit",
                    attr: { "aria-label": `Editar ${original.title}`, title: "Editar entrada" },
                });
                setIcon(edit, "pencil");
                edit.onclick = (event) => {
                    event.stopPropagation();
                    this.run(() => {
                        const updated = context.getSectionInfo(list);
                        if (!updated) throw new Error("Vuelve a abrir la nota y prueba otra vez.");
                        const current = parseNote(updated.text);
                        const row = readingEntries(list, updated, current).find((entry) => entry.li === li)?.row;
                        if (!row) throw new Error("La entrada ha cambiado. Abre de nuevo la nota.");
                        new EntryForm(this, file, current, { row }).open();
                    });
                };
                lifecycle.register(() => { edit.remove(); li.classList.remove("gptabla-row"); });
            }
            context.addChild(lifecycle);
        }
    }
};
