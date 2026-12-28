# Gptabla para Obsidian

Tablas visuales sin cabecera con miniatura a la izquierda, título y explicación a la derecha, y casillas opcionales. Cada tabla ocupa una sección de la nota y se puede editar como una lista Markdown. Gptabla funciona con los archivos locales de la bóveda.

## Instalar

1. Descomprime el ZIP en la carpeta `plugins` de la configuración de tu bóveda. En una instalación estándar, los archivos quedan dentro de `.obsidian/plugins/gptabla/`.
2. Vuelve a abrir Obsidian y activa **Gptabla** en **Ajustes → Complementos de la comunidad**. Requiere Obsidian 1.5.7 o posterior.
3. Abre una nota y ejecuta **Gptabla: Activar gptabla en esta nota** desde la paleta. Una nota con `cssclasses: [gptabla]` ya está preparada.

## Usar

- Ejecuta **Gptabla: Nueva tabla** y elige **Con casillas** o **Sin casillas**. Puedes combinar los dos modos dentro de la misma nota.
- En lectura, pulsa **Nueva entrada** sobre una lista o el lápiz de una fila. Puedes editar el título, la explicación y la imagen, duplicar la fila o eliminarla tras confirmar. Puedes elegir una imagen de la bóveda o adjuntar una desde el dispositivo.
- Usa **Quitar casillas** o **Añadir casillas** en la tabla. El comando **Gptabla: Cambiar casillas de una tabla** también funciona desde la paleta. Las marcas se recuperan al volver a activar las casillas. En lectura, las filas marcadas aparecen en gris al final cuando las casillas están activas.
- **Gptabla: Nueva entrada** y **Gptabla: Editar entrada** se pueden asignar en **Ajustes → Atajos** o añadir a la barra del editor móvil. El icono de lista con un signo más en la cinta abre el formulario de alta en la nota activa.

## Formato

```markdown
---
cssclasses: [gptabla]
---

## Compras

- [ ] ![[fotos/taza.webp|88]] **Taza de cerámica.** Una taza grande para el desayuno.
- [x] **Marcapáginas.** Elegido.

## Referencias

<!-- gptabla:plain -->

- ![[fotos/biblioteca.webp|88]] **Biblioteca.** Ideas para el estante del salón.
- **Guía de cerámica.** Apuntes del taller.
```

Las tablas de versiones anteriores siguen usando casillas. Para escribir a mano una tabla sin casillas, pon `<!-- gptabla:plain -->` al comienzo de su sección y escribe las filas como viñetas con título en negrita. Si quitas las casillas desde Gptabla, las marcas se guardan en comentarios Markdown al final de las filas correspondientes.

Cada entrada del formulario ocupa una línea y puede llevar una imagen local. Gptabla usa la carpeta de adjuntos configurada en Obsidian al subir imágenes.

## Licencia

[MIT](LICENSE).
