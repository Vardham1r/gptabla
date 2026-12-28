"use strict";

const {
    FuzzySuggestModal, MarkdownRenderChild, MarkdownView, Modal, Notice, Plugin,
    getFrontMatterInfo, getLanguage, setIcon,
} = require("obsidian");

const ENGLISH = {
    noSection: "No section",
    changed: "The entry or section has changed. Close the form and open it again.",
    modeChanged: "The table mode has changed. Open the note again.",
    mixedRows: "This section already has rows of the other kind. Move them under another heading before changing the table.",
    openFence: "Close the last code block before creating the table.",
    badTitle: "Write a title without double asterisks.",
    badImageName: "The image name contains characters that Obsidian links do not support.",
    badImageType: "Choose a PNG, JPG, WebP, GIF, AVIF, BMP or SVG image.",
    newTable: "New table", editEntry: "Edit entry", newEntry: "New entry",
    title: "Title", checkboxes: "Checkboxes", withChecks: "With checkboxes", withoutChecks: "Without checkboxes",
    cancel: "Cancel", createTable: "Create table", save: "Save", duplicate: "Duplicate", remove: "Delete…",
    confirmRemove: "Confirm deletion", confirmRemoveAll: "Delete entry and nested content",
    needTitle: "Write the table title.", tableFailed: "The table could not be created.",
    saveFailed: "The entry could not be saved.", actionFailed: "GPTable could not complete the action.",
    section: "Section", description: "Description", checked: "Checked",
    hint: "The first line goes next to the title. Everything below it is Markdown: start a line with “- ” for a nested list.",
    vaultImage: "Image from vault", uploadImage: "Upload image", removeImage: "Remove image", noImage: "No image",
    findImage: "Find an image…", findEntry: "Find an entry…", findTable: "Find a table…",
    toggleCommand: "Toggle checkboxes in a table", enableCommand: "Enable GPTable in this note",
    enableFirst: "Open a GPTable note or run “Enable GPTable in this note”.",
    noEntries: "This note has no GPTable entries yet.", noTables: "This note has no GPTable tables yet.",
    addChecks: "Add checkboxes", removeChecks: "Remove checkboxes",
    reopen: "The entry has changed. Open the note again.", edit: "Edit",
};
const SPANISH = {
    noSection: "Sin sección",
    changed: "La entrada o la sección ha cambiado. Cierra el formulario y vuelve a abrirlo.",
    modeChanged: "El modo de la tabla ha cambiado. Vuelve a abrir la nota.",
    mixedRows: "La sección ya tiene filas del otro modo. Muévelas a otro encabezado antes de cambiar la tabla.",
    openFence: "Cierra el último bloque de código antes de crear la tabla.",
    badTitle: "Escribe un título sin asteriscos dobles.",
    badImageName: "El nombre de la imagen contiene caracteres incompatibles con un enlace de Obsidian.",
    badImageType: "Elige una imagen PNG, JPG, WebP, GIF, AVIF, BMP o SVG.",
    newTable: "Nueva tabla", editEntry: "Editar entrada", newEntry: "Nueva entrada",
    title: "Título", checkboxes: "Casillas", withChecks: "Con casillas", withoutChecks: "Sin casillas",
    cancel: "Cancelar", createTable: "Crear tabla", save: "Guardar", duplicate: "Duplicar", remove: "Eliminar…",
    confirmRemove: "Confirmar eliminación", confirmRemoveAll: "Eliminar entrada y contenido anidado",
    needTitle: "Escribe el título de la tabla.", tableFailed: "No se pudo crear la tabla.",
    saveFailed: "No se pudo guardar la entrada.", actionFailed: "No se pudo completar la acción de GPTable.",
    section: "Sección", description: "Explicación", checked: "Marcada",
    hint: "La primera línea va junto al título. Lo que escribas debajo es Markdown: empieza una línea con «- » para anidar una lista.",
    vaultImage: "Imagen de la bóveda", uploadImage: "Subir imagen", removeImage: "Quitar imagen", noImage: "Sin imagen",
    findImage: "Buscar una imagen…", findEntry: "Buscar una entrada…", findTable: "Buscar una tabla…",
    toggleCommand: "Cambiar casillas de una tabla", enableCommand: "Activar GPTable en esta nota",
    enableFirst: "Abre una nota con GPTable o usa «Activar GPTable en esta nota».",
    noEntries: "Esta nota todavía no tiene entradas de GPTable.", noTables: "Esta nota todavía no tiene tablas de GPTable.",
    addChecks: "Añadir casillas", removeChecks: "Quitar casillas",
    reopen: "La entrada ha cambiado. Abre de nuevo la nota.", edit: "Editar",
};
const language = getLanguage?.() ?? window.localStorage.getItem("language") ?? "en";
const t = language.startsWith("es") ? SPANISH : ENGLISH;

const CHECKLIST_ROW = /^- \[([ xX])\][ \t]+(.*)$/;
const ROW_CONTENT = /^(?:!\[\[([^\]]+)\]\][ \t]+)?\*\*(.+?)\*\*(?:[ \t]+(.*))?$/;
const MODE_MARKER = /^<!-- gptabla:(checklist|plain) -->$/;
const CHECKED_MARKER = " <!-- gptabla:checked -->";
const INDENTED = /^(?: {2,}|\t)/;
const BLOCK_START = /^\s*(?:[-*+][ \t]|\d+[.)][ \t]|>|#{1,6}[ \t]|`{3}|~{3}|\|)/;
const IMAGE_FOLDER = "Gptabla";
const THUMBNAIL_SIDE = 320;
const IMAGE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i;

function classes(value) {
    if (Array.isArray(value)) return value;
    return typeof value === "string" ? value.split(/[\s,]+/).filter(Boolean) : [];
}

function enabled(frontmatter) {
    return classes(frontmatter?.cssclasses).concat(classes(frontmatter?.cssclass)).includes("gptabla");
}

// Everything indented below a row belongs to it, including blank lines in between.
function nestedLines(lines, index) {
    let end = index + 1;
    for (let next = end; next < lines.length; next++) {
        if (!lines[next].trim()) continue;
        if (!INDENTED.test(lines[next])) break;
        end = next + 1;
    }
    return lines.slice(index + 1, end);
}

function dedent(lines) {
    const indents = (list) => list.filter((line) => line.trim()).map((line) => line.match(/^[ \t]*/)[0]);
    const shared = (list) => list.reduce((prefix, indent) => {
        while (!indent.startsWith(prefix)) prefix = prefix.slice(0, -1);
        return prefix;
    });
    if (!lines.length) return { indent: "\t", body: "" };
    let source = lines;
    let indent = shared(indents(source));
    if (!indent) {
        source = lines.map((line) => line.replace(/^[ \t]+/, (space) => space.replace(/\t/g, "    ")));
        indent = shared(indents(source));
    }
    return { indent, body: source.map((line) => line.trim() ? line.slice(indent.length) : "").join("\n") };
}

function rowAt(lines, index, mode) {
    const line = lines[index];
    const task = line.match(CHECKLIST_ROW);
    const plain = mode === "plain" && !task && line.startsWith("- ");
    if (!plain && (mode !== "checklist" || !task)) return null;
    const savedCheck = plain && line.endsWith(CHECKED_MARKER);
    const content = plain ? line.slice(2, savedCheck ? -CHECKED_MARKER.length : undefined) : task[2];
    const match = content.match(ROW_CONTENT);
    if (!match) return null;
    const children = nestedLines(lines, index);
    const { indent, body } = dedent(children);
    const description = match[3] || "";
    return {
        index, line, content, children, indent, description,
        raw: [line, ...children].join("\n"),
        checked: plain ? savedCheck : task[1] !== " ",
        image: match[1] || "",
        title: match[2],
        text: [description, body].filter(Boolean).join("\n"),
    };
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
    const sections = [sectionAt(lines, -1, t.noSection, intro)];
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
        if (row) {
            section.rows.push(row);
            index += row.children.length;
        } else if (!section.hasOtherRows) section.hasOtherRows = Boolean(rowAt(lines, index, otherMode(section.mode)));
    }
    return { text, eol, lines, sections, fence };
}

function locate(current, original, item, candidates) {
    if (current.text === original.text) return candidates(current).find((candidate) => candidate.index === item.index);
    const matches = (note) => candidates(note).filter((candidate) => candidate.raw === item.raw);
    const currentMatches = matches(current);
    if (currentMatches.length === 1 && matches(original).length === 1) return currentMatches[0];
    throw new Error(t.changed);
}

function rows(note) {
    return note.sections.flatMap((section) => section.rows);
}

// "before" is the first row of the list whose button was used; a section can hold several lists.
function addRow(current, original, section, newLines, before) {
    const target = locate(current, original, section, (note) => note.sections);
    if (target.mode !== section.mode) throw new Error(t.modeChanged);
    const first = before ? locate(current, original, before, rows) : target.rows[0];
    if (first) {
        current.lines.splice(first.index, 0, ...newLines);
    } else {
        let start = target.marker === null ? target.start : target.marker + 1;
        while (start < current.lines.length - 1 && !current.lines[start].trim()) start++;
        if (target.index < 0 && /^(-{3,}|\*{3,}|_{3,})\s*$/.test(current.lines[start] || "")) start++;
        const above = current.lines[start - 1]?.trim() ? [""] : [];
        const below = current.lines[start] === "" ? [] : [""];
        current.lines.splice(start, 0, ...above, ...newLines, ...below);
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
    const target = locate(current, original, section, (note) => note.sections);
    if (target.mode !== section.mode) throw new Error(t.modeChanged);
    if (target.hasOtherRows) throw new Error(t.mixedRows);
    const mode = otherMode(target.mode);
    for (const row of target.rows) current.lines[row.index] = formatContent(row.content, row.checked, mode);
    const marker = `<!-- gptabla:${mode} -->`;
    if (target.marker === null) current.lines.splice(target.start, 0, "", marker, ...(current.lines[target.start]?.trim() ? [""] : []));
    else current.lines[target.marker] = marker;
    return current.lines.join(current.eol);
}

function appendTable(note, title, mode) {
    if (note.fence) throw new Error(t.openFence);
    const separator = note.eol.repeat(2);
    const gap = !note.text || note.text.endsWith(separator) ? "" : note.text.endsWith(note.eol) ? note.eol : separator;
    const usesHeadingRule = note.sections.some(({ index }) => note.lines[index - 2] === "-----" && note.lines[index - 1] === "");
    const rule = usesHeadingRule ? `-----${separator}` : "";
    return `${note.text}${gap}${rule}## ${title}${separator}<!-- gptabla:${mode} -->${note.eol}`;
}

function changeRow(current, original, row, newLines) {
    const target = locate(current, original, row, rows);
    current.lines.splice(target.index, 1 + target.children.length, ...(newLines ?? []));
    return current.lines.join(current.eol);
}

function splitText(text) {
    const lines = text.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd().split(/\r?\n/);
    const description = BLOCK_START.test(lines[0]) ? "" : lines.shift().trim();
    while (lines.length && !lines[0].trim()) lines.shift();
    return { description, body: lines };
}

function formatRow(draft, mode, row) {
    const title = draft.title.trim();
    if (!title || title.includes("**")) throw new Error(t.badTitle);
    let description = row?.description;
    let children = row?.children;
    if (!row || draft.text !== row.text) {
        const parts = splitText(draft.text);
        const indent = row?.indent ?? "\t";
        description = parts.description;
        children = parts.body.map((line) => line.trim() ? indent + line : "");
    }
    const image = draft.image ? `![[${draft.image}]] ` : "";
    const content = `${image}**${title}**${description ? ` ${description}` : ""}`;
    return [formatContent(content, draft.checked, mode), ...children];
}

// Rows show images at 88 px, so photos are stored as small copies. SVG and GIF files are kept as they are.
async function thumbnail(file) {
    const original = async () => ({ name: file.name, data: await file.arrayBuffer() });
    if (/\.(svg|gif)$/i.test(file.name)) return original();
    let bitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { return original(); }
    const scale = Math.min(1, THUMBNAIL_SIDE / Math.min(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.82));
    let blob = await encode("image/webp");
    // iOS cannot write WebP and returns PNG instead.
    if (blob && blob.type !== "image/webp" && /\.jpe?g$/i.test(file.name)) blob = await encode("image/jpeg");
    if (!blob || blob.size >= file.size) return original();
    const extension = { "image/webp": "webp", "image/jpeg": "jpg" }[blob.type] ?? "png";
    return { name: file.name.replace(/\.[^.]+$/, `.${extension}`), data: await blob.arrayBuffer() };
}

function imageLink(file) {
    if (/[\[\]|#^\r\n]/.test(file.path)) throw new Error(t.badImageName);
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
        return row && CHECKLIST_ROW.test(row.line) === li.classList.contains("task-list-item") ? [{ li, row }] : [];
    });
}

function continueList(event) {
    if (event.inputType !== "insertLineBreak") return;
    const field = event.target;
    const start = field.value.lastIndexOf("\n", field.selectionStart - 1) + 1;
    const item = field.value.slice(start, field.selectionStart).match(/^(\s*)([-*+]|\d+[.)])( \[[ xX]\])?\s+(.*)$/);
    if (!item) return;
    event.preventDefault();
    if (!item[4]) {
        field.setRangeText("", start, field.selectionEnd, "end");
        return;
    }
    const marker = item[2].replace(/\d+/, (number) => String(Number(number) + 1));
    field.setRangeText(`\n${item[1]}${marker}${item[3] ? " [ ]" : ""} `, field.selectionStart, field.selectionEnd, "end");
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
        this.setTitle(t.newTable);
        const form = this.contentEl.createEl("form", { cls: "gptabla-form" });
        const title = form.createEl("label", { text: t.title }).createEl("input", { type: "text" });
        title.required = true;
        const mode = form.createEl("label", { text: t.checkboxes }).createEl("select", { cls: "dropdown" });
        mode.createEl("option", { text: t.withChecks, attr: { value: "checklist" } });
        mode.createEl("option", { text: t.withoutChecks, attr: { value: "plain" } });
        const error = form.createEl("p", { cls: "gptabla-error", attr: { role: "alert" } });
        const actions = form.createDiv({ cls: "gptabla-actions gptabla-form-footer" });
        const cancel = actions.createEl("button", { type: "button", text: t.cancel });
        const create = actions.createEl("button", { type: "submit", text: t.createTable, cls: "mod-cta" });
        cancel.onclick = () => this.close();
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (create.disabled) return;
            if (!title.value.trim()) {
                error.textContent = t.needTitle;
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
                error.textContent = failure.message || t.tableFailed;
            } finally {
                create.disabled = false;
                cancel.disabled = false;
            }
        };
    }

    onClose() { this.contentEl.empty(); }
}

class EntryForm extends Modal {
    constructor(plugin, file, note, { row, section, before, draft } = {}) {
        super(plugin.app);
        this.plugin = plugin;
        this.file = file;
        this.note = note;
        this.row = draft ? null : row;
        this.before = before;
        this.defaultSection = section ?? note.sections.find((item) => item.rows.includes(row));
        const values = draft ?? row;
        this.image = values?.image || "";
        this.pendingImage = draft?.pendingImage ?? null;
        this.title = values?.title || "";
        this.text = values?.text || "";
        this.checked = !draft && Boolean(row?.checked);
        this.busy = false;
    }

    onOpen() {
        this.modalEl.addClass("gptabla-modal");
        this.setTitle(this.row ? t.editEntry : t.newEntry);
        const form = this.contentEl.createEl("form", { cls: "gptabla-form" });

        if (!this.row) {
            const label = form.createEl("label", { text: t.section });
            const select = label.createEl("select", { cls: "dropdown" });
            const sections = this.note.sections.filter((section) => section.index >= 0 || section.rows.length || section.marker !== null || this.note.sections.length === 1);
            for (const section of sections) {
                select.createEl("option", { text: section.label, attr: { value: String(section.index) } });
            }
            if (sections.includes(this.defaultSection)) select.value = String(this.defaultSection.index);
            this.sectionSelect = select;
        }

        const title = form.createEl("label", { text: t.title }).createEl("input", { type: "text" });
        title.value = this.title;
        title.required = true;
        const descriptionLabel = form.createEl("label", { text: t.description });
        const text = descriptionLabel.createEl("textarea");
        text.value = this.text;
        text.rows = Math.min(10, Math.max(4, this.text.split("\n").length + 1));
        text.addEventListener("beforeinput", continueList);
        descriptionLabel.createEl("small", { text: t.hint });

        const photo = form.createDiv({ cls: "gptabla-photo" });
        this.imageCaption = photo.createEl("span", { cls: "gptabla-image-caption" });
        const photoActions = photo.createDiv({ cls: "gptabla-actions" });
        const files = photo.createEl("input", { type: "file", cls: "gptabla-file-input", attr: { accept: "image/*" } });
        files.hidden = true;
        const choose = photoActions.createEl("button", { type: "button", text: t.vaultImage });
        choose.onclick = () => this.pickImage();
        const upload = photoActions.createEl("button", { type: "button", text: t.uploadImage });
        upload.onclick = () => files.click();
        files.onchange = () => {
            const file = files.files?.[0];
            if (!file) return;
            if (!IMAGE.test(file.name)) {
                this.showError(t.badImageType);
                files.value = "";
                return;
            }
            this.pendingImage = file;
            this.showError("");
            this.updateImage();
        };
        const clear = photoActions.createEl("button", { type: "button", text: t.removeImage });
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
        checklist.createSpan({ text: t.checked });
        const syncMode = () => {
            const section = this.selectedSection();
            checklist.hidden = section.mode === "plain";
        };
        if (this.sectionSelect) this.sectionSelect.onchange = syncMode;
        syncMode();
        this.errorEl = form.createEl("p", { cls: "gptabla-error", attr: { role: "alert" } });
        const actions = form.createDiv({ cls: "gptabla-actions gptabla-form-footer" });
        if (this.row) {
            const duplicate = actions.createEl("button", { type: "button", text: t.duplicate });
            duplicate.onclick = () => {
                this.close();
                new EntryForm(this.plugin, this.file, this.note, {
                    section: this.defaultSection, before: this.row,
                    draft: { title: title.value, text: text.value, image: this.image, pendingImage: this.pendingImage },
                }).open();
            };
            const remove = actions.createEl("button", { type: "button", text: t.remove });
            remove.onclick = () => this.confirmRemove(remove, actions);
        }
        const cancel = actions.createEl("button", { type: "button", text: t.cancel });
        cancel.onclick = () => this.close();
        actions.createEl("button", { type: "submit", text: t.save, cls: "mod-cta" });
        form.onsubmit = (event) => {
            event.preventDefault();
            this.commit(form, { title: title.value, text: text.value, checked: checked.checked });
        };
        this.form = form;
    }

    selectedSection() {
        if (this.row) return this.defaultSection;
        return this.note.sections.find((item) => item.index === Number(this.sectionSelect.value));
    }

    updateImage() {
        this.imageCaption.textContent = this.pendingImage?.name || this.image.split("|")[0] || t.noImage;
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
        picker.setPlaceholder(t.findImage);
        picker.open();
    }

    confirmRemove(button, actions) {
        if (this.busy) return;
        button.disabled = true;
        const confirm = actions.createEl("button", { type: "button", text: this.row.children.length ? t.confirmRemoveAll : t.confirmRemove, cls: "mod-warning" });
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
            const before = section === this.defaultSection ? this.before : undefined;
            const edit = (content) => {
                const newLines = draft && formatRow({ ...draft, image: this.image }, section.mode, this.row);
                return this.row
                    ? changeRow(parseNote(content), this.note, this.row, newLines)
                    : addRow(parseNote(content), this.note, section, newLines, before);
            };
            let uploaded;
            if (draft && this.pendingImage) {
                edit(await this.plugin.noteText(this.file)); // Fail before creating the image.
                uploaded = await this.plugin.saveImage(this.pendingImage, this.file);
                this.image = imageLink(uploaded);
                this.pendingImage = null;
                this.updateImage();
            }
            await this.plugin.updateNote(this.file, (content) => {
                // Another plugin may have renamed the new image in the meantime.
                if (uploaded) this.image = imageLink(uploaded);
                return edit(content);
            });
            this.close();
        } catch (error) {
            this.showError(error.message || t.saveFailed);
        } finally {
            this.busy = false;
            for (const button of buttons) button.disabled = false;
        }
    }

    onClose() { this.contentEl.empty(); }
}

module.exports = class GPTable extends Plugin {
    onload() {
        this.command("add-entry", t.newEntry, "list-plus", true, (file) => this.openNew(file));
        this.command("edit-entry", t.editEntry, "pencil", true, (file) => this.chooseEntry(file));
        this.command("add-table", t.newTable, "list", true, (file) => new TableForm(this, file).open());
        this.command("toggle-checks", t.toggleCommand, "list-checks", true, (file) => this.chooseTable(file));
        this.command("enable-note", t.enableCommand, "list-checks", false, (file) => this.enableNote(file));
        this.addRibbonIcon("list-plus", `GPTable: ${t.newEntry}`, () => {
            const file = this.app.workspace.getActiveFile();
            if (this.isEnabled(file)) this.run(() => this.openNew(file));
            else new Notice(t.enableFirst);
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
        catch (error) { new Notice(error.message || t.actionFailed); }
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

    async saveImage(source, note) {
        const { name, data } = await thumbnail(source);
        const { vault, fileManager } = this.app;
        const available = await fileManager.getAvailablePathForAttachment(name.replace(/[\[\]|#^\\/:?*"<>\r\n]/g, "-"), note.path);
        const slash = available.lastIndexOf("/");
        const parent = slash < 0 ? "" : available.slice(0, slash);
        const folder = parent.split("/").at(-1) === IMAGE_FOLDER ? parent : [parent, IMAGE_FOLDER].filter(Boolean).join("/");
        if (!(await vault.adapter.exists(folder))) await vault.createFolder(folder);
        const [, base, extension] = available.slice(slash + 1).match(/^(.*)(\.[^.]+)$/);
        let path = `${folder}/${base}${extension}`;
        for (let count = 1; await vault.adapter.exists(path); count++) path = `${folder}/${base} ${count}${extension}`;
        imageLink({ path });
        return vault.createBinary(path, data);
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
        new EntryForm(this, file, note, { section, before: section?.rows.find((row) => row.index === location?.line) }).open();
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
            picker.setPlaceholder(t.findEntry);
            picker.open();
        } else {
            new Notice(t.noEntries);
        }
    }

    toggleMode(file, note, section) {
        return this.updateNote(file, (text) => changeMode(parseNote(text), note, section));
    }

    async chooseTable(file) {
        const note = parseNote(await this.noteText(file));
        const tables = note.sections.filter((section) => section.rows.length || section.marker !== null);
        if (!tables.length) {
            new Notice(t.noTables);
            return;
        }
        const picker = new Picker(this.app, tables,
            (section) => `${section.label} · ${section.mode === "plain" ? t.addChecks : t.removeChecks}`,
            (section) => this.run(() => this.toggleMode(file, note, section)));
        picker.setPlaceholder(t.findTable);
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
            toolbar.className = "gptabla-list-actions";
            const iconButton = (icon, label) => {
                const button = toolbar.createEl("button", { type: "button", cls: "gptabla-icon", attr: { "aria-label": label } });
                setIcon(button, icon);
                return button;
            };
            const add = iconButton("plus", t.newEntry);
            add.onclick = () => this.run(() => this.openNew(file, { text: note.text, line: first.index }));
            const toggle = section.mode === "plain" ? iconButton("list-checks", t.addChecks) : iconButton("list", t.removeChecks);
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
                    type: "button", cls: "gptabla-icon gptabla-edit",
                    attr: { "aria-label": `${t.edit} ${original.title}` },
                });
                setIcon(edit, "pencil");
                edit.onclick = (event) => {
                    event.stopPropagation();
                    this.run(() => {
                        const updated = context.getSectionInfo(list);
                        if (!updated) throw new Error(t.reopen);
                        const current = parseNote(updated.text);
                        const row = readingEntries(list, updated, current).find((entry) => entry.li === li)?.row;
                        if (!row) throw new Error(t.reopen);
                        new EntryForm(this, file, current, { row }).open();
                    });
                };
                lifecycle.register(() => { edit.remove(); li.classList.remove("gptabla-row"); });
            }
            context.addChild(lifecycle);
        }
    }
};
