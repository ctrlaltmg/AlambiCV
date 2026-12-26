/**
 * Creates an element. Text always goes in as text, so nothing that comes from a CV or from an
 * employer's site can become markup.
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {Tag} tag
 * @param {Partial<HTMLElementTagNameMap[Tag]>} [properties]
 * @param {...(Node | string | null | false | undefined)} children
 * @returns {HTMLElementTagNameMap[Tag]}
 */
export const h = (tag, properties = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) element.append(child);
  }
  return element;
};

/**
 * @template {HTMLElement} [Type=HTMLElement]
 * @param {string} id
 */
export const byId = (id) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element: ${id}`);
  return /** @type {Type} */ (element);
};

/**
 * A link to another site, which is not told where the visit comes from.
 * @param {string} url
 * @param {string} text
 * @param {string} [className]
 */
export const outside = (url, text, className = "") =>
  h("a", { href: url, target: "_blank", rel: "noopener noreferrer", className }, text);

/**
 * A checkbox with its label.
 * @param {string} text
 * @param {boolean} checked
 * @param {(checked: boolean) => void} onChange
 */
export const checkbox = (text, checked, onChange) => {
  const input = h("input", { type: "checkbox", checked });
  input.addEventListener("change", () => onChange(input.checked));
  return h("label", { className: "check" }, input, text);
};
