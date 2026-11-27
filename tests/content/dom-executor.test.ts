import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomExecutor } from '../../src/content/dom-executor';
import { OVERLAY_ATTR } from '../../src/content/highlight';

describe('content/dom-executor', () => {
  let executor: DomExecutor;

  beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-imacros-ondialog');
    executor = new DomExecutor({ rootDoc: document, retryIntervalMs: 10 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fills text inputs and textareas via native prototype setter with React-compatible events', async () => {
    document.body.innerHTML = `
      <form action="/post">
        <input type="text" name="custname" />
        <textarea name="comments"></textarea>
      </form>
    `;

    const input = document.querySelector('input[name="custname"]') as HTMLInputElement;
    const textarea = document.querySelector('textarea[name="comments"]') as HTMLTextAreaElement;

    const inputDescriptorSpy = vi.spyOn(
      HTMLInputElement.prototype,
      'value',
      'set',
    );
    const events: string[] = [];
    for (const type of ['focus', 'input', 'change', 'blur']) {
      input.addEventListener(type, () => events.push(type));
    }

    const res1 = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'INPUT:TEXT',
      form: 'ACTION:*',
      attr: 'NAME:custname',
      content: 'Ada<SP>Lovelace',
      timeoutStepSec: 1,
      highlightElement: true,
      replaySpeed: 'FAST',
    });

    expect(res1).toEqual({ ok: true, matchedTag: 'INPUT' });
    expect(input.value).toBe('Ada Lovelace');
    expect(inputDescriptorSpy).toHaveBeenCalledWith('Ada Lovelace');
    expect(events).toEqual(['focus', 'input', 'change', 'blur']);
    expect(
      document.querySelectorAll(`[${OVERLAY_ATTR}="true"]`).length,
    ).toBeGreaterThanOrEqual(1);

    const res2 = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'TEXTAREA',
      attr: 'NAME:comments',
      content: 'Line<SP>1<BR>Line<SP>2',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });

    expect(res2).toEqual({ ok: true, matchedTag: 'TEXTAREA' });
    expect(textarea.value).toBe('Line 1\nLine 2');
  });

  it('handles checkbox, radio, button clicks, and <select> %, $, # modes', async () => {
    document.body.innerHTML = `
      <form>
        <input type="checkbox" name="agree" />
        <input type="radio" name="tier" value="basic" />
        <input type="radio" name="tier" value="pro" />
        <select name="country">
          <option value="us">United States</option>
          <option value="uk">United Kingdom</option>
          <option value="jp">Japan</option>
        </select>
        <button id="submit-btn" type="button">Submit</button>
      </form>
    `;

    const checkbox = document.querySelector('input[name="agree"]') as HTMLInputElement;
    const proRadio = document.querySelector('input[value="pro"]') as HTMLInputElement;
    const select = document.querySelector('select[name="country"]') as HTMLSelectElement;
    const button = document.getElementById('submit-btn')!;

    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'INPUT:CHECKBOX',
      attr: 'NAME:agree',
      content: 'YES',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(checkbox.checked).toBe(true);

    // Idempotent YES keeps checkbox checked
    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'INPUT:CHECKBOX',
      attr: 'NAME:agree',
      content: 'YES',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(checkbox.checked).toBe(true);

    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'INPUT:CHECKBOX',
      attr: 'NAME:agree',
      content: 'NO',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(checkbox.checked).toBe(false);

    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'INPUT:RADIO',
      attr: 'NAME:tier&&VALUE:pro',
      content: 'YES',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(proRadio.checked).toBe(true);

    // %value
    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'SELECT',
      attr: 'NAME:country',
      content: '%uk',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(select.value).toBe('uk');

    // $label*
    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'SELECT',
      attr: 'NAME:country',
      content: '$United<SP>States',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(select.value).toBe('us');

    // #index (1-based)
    await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'SELECT',
      attr: 'NAME:country',
      content: '#3',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(select.value).toBe('jp');

    // Non-existent option returns error
    const badSelect = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'SELECT',
      attr: 'NAME:country',
      content: '%zz',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(badSelect.ok).toBe(false);

    let clicked = false;
    button.addEventListener('click', () => {
      clicked = true;
    });
    const clickRes = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'BUTTON',
      attr: 'ID:submit-btn',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(clickRes).toEqual({ ok: true, matchedTag: 'BUTTON' });
    expect(clicked).toBe(true);
  });

  it('extracts TXT, TXTALL, HTM, HREF, ALT, TITLE, CHECKED and returns #EANF# when missing', async () => {
    document.body.innerHTML = `
      <h1 title="Main Title">Example Domain</h1>
      <a href="https://example.com/docs" title="Docs">Read Docs</a>
      <img src="/logo.png" alt="Brand Logo" />
      <input type="checkbox" id="opt" checked />
      <select id="sel">
        <option value="a">Alpha</option>
        <option value="b" selected>Beta</option>
      </select>
    `;

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'H1',
        attr: '*',
        extract: 'TXT',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: 'Example Domain', matchedTag: 'H1' });

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'A',
        attr: '*',
        extract: 'HREF',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: 'https://example.com/docs', matchedTag: 'A' });

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'H1',
        attr: '*',
        extract: 'HTM',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({
      ok: true,
      extracted: '<h1 title="Main Title">Example Domain</h1>',
      matchedTag: 'H1',
    });

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'IMG',
        attr: '*',
        extract: 'ALT',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: 'Brand Logo', matchedTag: 'IMG' });

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'H1',
        attr: '*',
        extract: 'TITLE',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: 'Main Title', matchedTag: 'H1' });

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'INPUT:CHECKBOX',
        attr: 'ID:opt',
        extract: 'CHECKED',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: 'YES', matchedTag: 'INPUT' });

    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'SELECT',
        attr: 'ID:sel',
        extract: 'TXTALL',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: 'Alpha[OPTION]Beta', matchedTag: 'SELECT' });

    // Missing extract yields #EANF# with ok: true
    expect(
      await executor.execute({
        kind: 'TAG',
        pos: '1',
        type: 'DIV',
        attr: 'ID:nonexistent',
        extract: 'TXT',
        timeoutStepSec: 0,
        highlightElement: false,
        replaySpeed: 'FAST',
      }),
    ).toEqual({ ok: true, extracted: '#EANF#', matchedTag: 'DIV' });

    // Missing non-extract yields ok: false
    const missingAction = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'DIV',
      attr: 'ID:nonexistent',
      timeoutStepSec: 0,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(missingAction.ok).toBe(false);
  });

  it('retries element lookup for dynamically rendered SPA content and tracks relative POS anchors', async () => {
    document.body.innerHTML = `<div id="root"></div>`;

    setTimeout(() => {
      const root = document.getElementById('root')!;
      root.innerHTML = `
        <span class="label">Before</span>
        <strong id="anchor">Target Label</strong>
        <span class="value">$42.00</span>
      `;
    }, 35);

    const anchorRes = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'STRONG',
      attr: 'TXT:Target*',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(anchorRes).toEqual({ ok: true, matchedTag: 'STRONG' });

    const nextRes = await executor.execute({
      kind: 'TAG',
      pos: 'R1',
      type: 'SPAN',
      attr: '*',
      extract: 'TXT',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(nextRes).toEqual({ ok: true, extracted: '$42.00', matchedTag: 'SPAN' });
  });

  it('executes EVENT commands via CSS selector and XPath, including KEYPRESS typing', async () => {
    document.body.innerHTML = `
      <div>
        <button id="ev-btn">Hover & Click</button>
        <input id="ev-input" type="text" />
      </div>
    `;

    const btn = document.getElementById('ev-btn')!;
    const input = document.getElementById('ev-input') as HTMLInputElement;
    const seen: string[] = [];

    btn.addEventListener('mouseover', () => seen.push('mouseover'));
    btn.addEventListener('click', (e) =>
      seen.push(`click:${e.ctrlKey ? 'ctrl' : 'plain'}`),
    );
    btn.addEventListener('dblclick', () => seen.push('dblclick'));

    await executor.execute({
      kind: 'EVENT',
      eventType: 'MOUSEOVER',
      selector: '#ev-btn',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });

    await executor.execute({
      kind: 'EVENT',
      eventType: 'CLICK',
      xpath: '//button[@id="ev-btn"]',
      modifiers: 'ctrl',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });

    await executor.execute({
      kind: 'EVENT',
      eventType: 'DBLCLICK',
      selector: '#ev-btn',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });

    expect(seen).toEqual(['mouseover', 'click:ctrl', 'dblclick']);

    const keyEvents: string[] = [];
    input.addEventListener('keydown', (e) => keyEvents.push(`down:${e.key}`));
    input.addEventListener('change', () => keyEvents.push('change'));

    const typeRes = await executor.execute({
      kind: 'EVENT',
      eventType: 'KEYPRESS',
      selector: '#ev-input',
      chars: 'hi',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });

    expect(typeRes).toEqual({ ok: true, matchedTag: 'INPUT' });
    expect(input.value).toBe('hi');
    expect(keyEvents).toEqual(['down:h', 'down:i', 'change']);
  });

  it('switches into same-origin iframes via FRAME and frameSelector, and handles PROMPT & ONDIALOG', async () => {
    document.body.innerHTML = `
      <h1 id="top-title">Top Page</h1>
      <iframe name="childFrame" id="child-iframe"></iframe>
    `;
    const iframe = document.getElementById('child-iframe') as HTMLIFrameElement;
    const iframeDoc = iframe.contentDocument!;
    iframeDoc.open();
    iframeDoc.write('<!doctype html><html><body><p id="inside">Inside Frame</p></body></html>');
    iframeDoc.close();

    // Switch via FRAME F=1
    const frameRes = await executor.execute({
      kind: 'FRAME',
      frameIndex: 1,
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(frameRes).toEqual({ ok: true });

    const insideExtract = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'P',
      attr: 'ID:inside',
      extract: 'TXT',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(insideExtract).toEqual({ ok: true, extracted: 'Inside Frame', matchedTag: 'P' });

    // Reset back to top frame with F=0
    await executor.execute({
      kind: 'FRAME',
      frameIndex: 0,
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });

    // Direct frameSelector by name still queries iframe
    const byNameExtract = await executor.execute({
      kind: 'TAG',
      pos: '1',
      type: 'P',
      attr: 'ID:inside',
      extract: 'TXT',
      frameSelector: { name: 'childFrame' },
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(byNameExtract).toEqual({ ok: true, extracted: 'Inside Frame', matchedTag: 'P' });

    // PROMPT
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('Entered Text');
    const promptRes = await executor.execute({
      kind: 'PROMPT',
      message: 'Your name?',
      defaultValue: 'Guest',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(promptSpy).toHaveBeenCalledWith('Your name?', 'Guest');
    expect(promptRes).toEqual({ ok: true, promptValue: 'Entered Text' });

    // ONDIALOG
    const dialogRes = await executor.execute({
      kind: 'ONDIALOG',
      pos: 1,
      button: 'OK',
      content: 'Confirm',
      timeoutStepSec: 1,
      highlightElement: false,
      replaySpeed: 'FAST',
    });
    expect(dialogRes).toEqual({ ok: true });
    expect(executor.getDialogPolicies()).toEqual([
      { pos: 1, button: 'OK', content: 'Confirm' },
    ]);
  });
});
