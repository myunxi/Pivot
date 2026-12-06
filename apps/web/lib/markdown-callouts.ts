/**
 * GitHub alert syntax (`> [!NOTE]`) as a rehype transform.
 *
 * react-markdown has no callout support; the blockquote keeps its normal
 * structure and gains `markdown-callout-<type>` so the renderer can style it.
 * Marker text is removed from the paragraph.
 */

export const CALLOUT_TYPES = [
  'note',
  'tip',
  'important',
  'warning',
  'caution',
] as const;

export type CalloutType = (typeof CALLOUT_TYPES)[number];

const MARKER_REGEX = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:\r?\n)?/i;
const CLASS_REGEX = /(?:^|\s)markdown-callout-(note|tip|important|warning|caution)(?:\s|$)/i;

interface HastText {
  type: 'text';
  value: string;
}

interface HastElement {
  type: 'element';
  tagName: string;
  properties?: Record<string, unknown>;
  children: HastNode[];
}

interface HastParent {
  type: 'root' | 'element';
  children: HastNode[];
}

type HastNode = HastText | HastElement;

function isElement(node: HastNode): node is HastElement {
  return node.type === 'element';
}

function isWhitespaceText(node: HastNode): boolean {
  return node.type === 'text' && node.value.trim() === '';
}

/** Read the alert type out of an element's className. */
export function calloutTypeFromClassName(className: unknown): CalloutType | null {
  const value = Array.isArray(className) ? className.join(' ') : className;
  if (typeof value !== 'string') return null;
  const match = CLASS_REGEX.exec(value);
  return match ? (match[1].toLowerCase() as CalloutType) : null;
}

function addClasses(element: HastElement, type: CalloutType): void {
  const existing = element.properties?.className;
  const classes = Array.isArray(existing)
    ? existing.map(String)
    : typeof existing === 'string'
      ? existing.split(/\s+/).filter(Boolean)
      : [];
  if (!classes.includes('markdown-callout')) classes.push('markdown-callout');
  const typeClass = `markdown-callout-${type}`;
  if (!classes.includes(typeClass)) classes.push(typeClass);
  element.properties = { ...element.properties, className: classes };
}

/**
 * Strip `[!TYPE]` from the first paragraph and tag the blockquote. Returns the
 * callout type when the blockquote was recognized.
 */
function transformBlockquote(blockquote: HastElement): CalloutType | null {
  const first = blockquote.children.find((child) => !isWhitespaceText(child));
  if (!first || !isElement(first) || first.tagName !== 'p') return null;

  const markerNode = first.children.find(
    (child) => child.type === 'text' && child.value.trim() !== '',
  ) as HastText | undefined;
  if (!markerNode) return null;

  const match = MARKER_REGEX.exec(markerNode.value);
  if (!match) return null;

  const type = match[1].toLowerCase() as CalloutType;
  markerNode.value = markerNode.value.slice(match[0].length);
  addClasses(blockquote, type);

  if (markerNode.value.trim() === '') {
    first.children = first.children.filter((child) => child !== markerNode);
  }
  if (first.children.every(isWhitespaceText)) {
    blockquote.children = blockquote.children.filter((child) => child !== first);
  }
  return type;
}

function visit(parent: HastParent): void {
  for (const child of parent.children) {
    if (!isElement(child)) continue;
    if (child.tagName === 'blockquote') transformBlockquote(child);
    visit(child);
  }
}

/** Rehype plugin: transform GitHub alert blockquotes into styled classes. */
export function markdownCallouts() {
  return (tree: HastParent): void => {
    visit(tree);
  };
}

export default markdownCallouts;
