import { readZip } from "./cv/zip.js";

/** @typedef {{ renderAsync: (data: ArrayBuffer, body: HTMLElement, styles: HTMLElement, options: object) => Promise<unknown> }} Viewer */

/** The part of JSZip that the viewer asks for, on top of our own reader and its size limits. */
const JSZip = {
  /** @param {ArrayBuffer} buffer */
  loadAsync: async (buffer) => ({
    files: Object.fromEntries(
      [...(await readZip(buffer))].map(([name, bytes]) => [
        name,
        {
          /** @param {string} type */
          async: async (type) => {
            if (type === "blob") return new Blob([/** @type {BlobPart} */ (bytes)]);
            return type === "uint8array" ? bytes : new TextDecoder().decode(bytes);
          },
        },
      ]),
    ),
  }),
};

/** @returns {Promise<Viewer>} */
const loadViewer = async () => {
  const scope = /** @type {any} */ (globalThis);
  scope.JSZip = JSZip;
  // A variable keeps the type checker from looking for this file on the disk.
  const library = new URL("vendor/docx-preview.min.js", import.meta.url).href;
  await import(library);
  return scope.docx;
};

/**
 * Shows a Word file on the sheet that is printed.
 * @param {ArrayBuffer} buffer
 * @param {HTMLElement} sheet
 * @returns {Promise<() => void>} Removes its styles.
 */
export const showWord = async (buffer, sheet) => {
  const viewer = await loadViewer();
  const holder = document.createElement("div");
  await viewer.renderAsync(buffer, sheet, holder, {
    inWrapper: false,
    // They could bring in content of any kind, and a CV has no use for them.
    renderAltChunks: false,
  });
  // The policy of the page ignores <style> elements, so their rules are added from here.
  const styles = [...holder.querySelectorAll("style")].map((element) => {
    const style = new CSSStyleSheet();
    style.replaceSync(element.textContent);
    return style;
  });
  document.adoptedStyleSheets.push(...styles);
  // An image that has not loaded would be missing from the PDF.
  await Promise.all(
    [...sheet.querySelectorAll("img")].map((image) => image.decode().catch(() => {})),
  );
  return () => {
    for (const image of sheet.querySelectorAll("img")) URL.revokeObjectURL(image.src);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (style) => !styles.includes(style),
    );
  };
};
