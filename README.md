# GPTable for Obsidian

Turn plain Markdown lists into visual tables: a thumbnail on the left, a title and description on the right, optional checkboxes, and nested lists inside each row. Your notes stay plain Markdown, and GPTable works offline with the files in your vault.

![A note with a packing checklist and a reading list, each row with a thumbnail](images/overview.png)

## Features

- **Rows with thumbnails.** Pick an image from the vault or upload one.
- **Nested Markdown.** Put bullet points, numbered lists, tasks or paragraphs inside a row.
- **Optional checkboxes.** Checked rows turn grey and move to the end of the list in reading view.
- **Editing from reading view.** Add, edit, duplicate and delete rows without touching the Markdown.
- **Desktop and mobile.** The interface is available in English and Spanish and follows the Obsidian language.

## Install

1. Extract the ZIP into the `plugins` folder of your vault configuration. In a standard setup the files end up in `.obsidian/plugins/gptabla/`.
2. Restart Obsidian and enable **GPTable** in **Settings → Community plugins**. It requires Obsidian 1.5.7 or later.
3. Open a note and run **GPTable: Enable GPTable in this note** from the command palette. This adds `cssclasses: [gptabla]` to the note.

## Use

Run **GPTable: New table** to create a section, with or without checkboxes. In reading view, small icons appear above each list:

- **+** adds an entry to that list.
- **The list icon** adds or removes the checkboxes of every row in the section. Checked rows are remembered if you turn checkboxes back on.
- **The pencil** in each row opens the form. On desktop it appears when you hover over the row.

![The form for editing an entry, with a nested list in the description](images/edit-form.png)

### Nested lists

The first line of the description goes next to the title. Everything below it is Markdown and belongs to the row. Start a line with `- ` for a bullet point, `1. ` for a numbered list or `- [ ] ` for a task. Press Enter to continue the list, and indent a line to nest it further.

Deleting an entry also deletes its nested content, after you confirm.

### Images

Uploaded photos are saved as small copies (320 px on the short side) in a `Gptabla` folder inside your attachment folder. The original photo is not copied to the vault. GIF and SVG files are saved unchanged.

### On your phone

<img src="images/phone.png" alt="The same note on a phone" width="300">

You can add **GPTable: New entry** and **GPTable: Edit entry** to the mobile toolbar.

## Format

```markdown
---
cssclasses: [gptabla]
---

## Packing

- [ ] ![[images/tent.svg|88]] **Tent.** Check it before leaving.
	- Poles and pegs
	- Rain cover
- [x] **Enamel mug.** One each.

## Reading list

<!-- gptabla:plain -->

- ![[images/book.svg|88]] **Trail guide.** Two routes to compare:
	1. Lake loop, *2 hours*
	2. Ridge path, *4 hours*
```

Each row starts with an optional image, followed by a title in bold. Put `<!-- gptabla:plain -->` at the start of a section to write rows without checkboxes.

## License

[MIT](LICENSE).
