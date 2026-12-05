import assert from "node:assert/strict";
import { test } from "node:test";
import { toHtml } from "./board-markdown.ts";

test("a fenced block is code up to its closing fence, and the text after it is a paragraph", () => {
  assert.equal(toHtml("```\na < b\n```\nafter"), "<pre><code>a &lt; b</code></pre>\n<p>after</p>");
});

test("a fence that is never closed runs to the end of the text, and a fence alone is an empty block", () => {
  assert.equal(toHtml("```\nstill code\nto the end"), "<pre><code>still code\nto the end</code></pre>");
  assert.equal(toHtml("```"), "<pre><code></code></pre>");
});

test("a quote is every `>` line in a run, to the end of the text or up to the first line that is not one", () => {
  assert.equal(toHtml("> one\n> two"), "<blockquote><p>one two</p></blockquote>");
  assert.equal(toHtml("> quoted\nplain"), "<blockquote><p>quoted</p></blockquote>\n<p>plain</p>");
});

test("a list is every item line of its kind in a run, and a list of the other kind starts a new one", () => {
  assert.equal(toHtml("- a\n* b\n1. c\n2. d\ntext"), "<ul><li>a</li><li>b</li></ul>\n<ol><li>c</li><li>d</li></ol>\n<p>text</p>");
  assert.equal(toHtml("- only"), "<ul><li>only</li></ul>");
});
