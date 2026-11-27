import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordedCommandPayload } from '../../src/shared/types';
import {
  OVERLAY_ATTR,
  RECORDING_INDICATOR_ID,
} from '../../src/content/highlight';
import { DomRecorder } from '../../src/content/recorder';
import {
  createContentMessageHandler,
  registerContentRuntime,
} from '../../src/content/index';

describe('content/recorder and runtime entry', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    delete (globalThis as { __imacrosContentLoaded?: boolean }).__imacrosContentLoaded;
  });

  it('records clean TAG commands without noisy click+change duplication', () => {
    document.body.innerHTML = `
      <form id="signup">
        <label for="email-input">Email</label>
        <input id="email-input" type="email" name="email" />
        <input id="terms" type="checkbox" name="terms" />
        <select id="plan" name="plan">
          <option value="free">Free</option>
          <option value="pro">Pro</option>
        </select>
        <button id="save-btn" type="button"><span>Save Profile</span></button>
      </form>
      <div ${OVERLAY_ATTR}="true">
        <button id="overlay-btn" type="button">Overlay Ignore</button>
      </div>
    `;

    const emitted: RecordedCommandPayload[] = [];
    const recorder = new DomRecorder({
      doc: document,
      emit: (payload) => emitted.push(payload),
    });

    recorder.start('TAG');
    expect(document.getElementById(RECORDING_INDICATOR_ID)?.textContent).toContain(
      'iMacRos Recording (TAG)',
    );

    const email = document.getElementById('email-input') as HTMLInputElement;
    const terms = document.getElementById('terms') as HTMLInputElement;
    const plan = document.getElementById('plan') as HTMLSelectElement;
    const btnSpan = document.querySelector('#save-btn span') as HTMLElement;
    const overlayBtn = document.getElementById('overlay-btn') as HTMLButtonElement;
    const emailLabel = document.querySelector('label[for="email-input"]') as HTMLLabelElement;

    // Clicking text input or its label should NOT emit a click command
    emailLabel.click();
    email.click();
    expect(emitted).toHaveLength(0);

    // Changing text input emits a single TAG fill command
    email.value = 'ada@analytical.org';
    email.dispatchEvent(new Event('change', { bubbles: true }));
    expect(emitted).toHaveLength(1);
    expect(emitted[0].command).toBe(
      'TAG POS=1 TYPE=INPUT:EMAIL FORM=ID:signup ATTR=ID:email-input CONTENT=ada@analytical.org',
    );

    // Checkbox change records YES
    terms.checked = true;
    terms.dispatchEvent(new Event('change', { bubbles: true }));
    expect(emitted).toHaveLength(2);
    expect(emitted[1].command).toBe(
      'TAG POS=1 TYPE=INPUT:CHECKBOX FORM=ID:signup ATTR=ID:terms CONTENT=YES',
    );

    // Select change records %value
    plan.value = 'pro';
    plan.dispatchEvent(new Event('change', { bubbles: true }));
    expect(emitted).toHaveLength(3);
    expect(emitted[2].command).toBe(
      'TAG POS=1 TYPE=SELECT FORM=ID:signup ATTR=ID:plan CONTENT=%pro',
    );

    // Clicking child span inside button normalizes to the button
    btnSpan.click();
    expect(emitted).toHaveLength(4);
    expect(emitted[3].command).toBe(
      'TAG POS=1 TYPE=BUTTON FORM=ID:signup ATTR=ID:save-btn',
    );

    // Overlay elements are completely ignored
    overlayBtn.click();
    expect(emitted).toHaveLength(4);

    // Stop removes listeners & indicator
    recorder.stop();
    expect(document.getElementById(RECORDING_INDICATOR_ID)).toBeNull();
    btnSpan.click();
    expect(emitted).toHaveLength(4);
  });

  it('records EVENT commands and avoids duplicate text emission on Enter + blur change', () => {
    document.body.innerHTML = `
      <input id="search-box" type="text" />
      <button id="go-btn" type="button">Go</button>
    `;

    const emitted: RecordedCommandPayload[] = [];
    const recorder = new DomRecorder({
      doc: document,
      emit: (payload) => emitted.push(payload),
    });

    recorder.start('EVENT');
    const search = document.getElementById('search-box') as HTMLInputElement;
    search.value = 'vitest';

    // Pressing Enter records the typed chars and Enter key
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    // Subsequent blur change with same value must NOT duplicate KEYPRESS CHARS
    search.dispatchEvent(new Event('change', { bubbles: true }));

    document.getElementById('go-btn')!.click();

    expect(emitted.map((item) => item.command)).toEqual([
      'EVENT TYPE=KEYPRESS SELECTOR="#search-box" CHARS="vitest"',
      'EVENT TYPE=KEYPRESS SELECTOR="#search-box" KEY=13',
      'EVENT TYPE=CLICK SELECTOR="#go-btn" BUTTON=0',
    ]);

    recorder.stop();
  });

  it('handles PING, START_RECORDING, STOP_RECORDING, EXEC_DOM_COMMAND and registers idempotently', async () => {
    document.body.innerHTML = `<h2 id="heading">Hello</h2>`;

    const startSpy = vi.fn();
    const stopSpy = vi.fn();
    const executeSpy = vi.fn().mockResolvedValue({ ok: true, extracted: 'Hello' });

    const handler = createContentMessageHandler(
      { execute: executeSpy } as never,
      { start: startSpy, stop: stopSpy } as never,
    );

    const pingResp = vi.fn();
    const isPingAsync = handler({ type: 'PING' }, {}, pingResp);
    expect(isPingAsync).toBe(false);
    expect(pingResp).toHaveBeenCalledWith({ ok: true, data: { ready: true } });

    const startResp = vi.fn();
    handler({ type: 'START_RECORDING', mode: 'TAG', tabId: 7 }, {}, startResp);
    expect(startSpy).toHaveBeenCalledWith('TAG');
    expect(startResp).toHaveBeenCalledWith({
      ok: true,
      data: { isRecording: true, mode: 'TAG' },
    });

    const stopResp = vi.fn();
    handler({ type: 'STOP_RECORDING', tabId: 7 }, {}, stopResp);
    expect(stopSpy).toHaveBeenCalled();
    expect(stopResp).toHaveBeenCalledWith({ ok: true, data: { isRecording: false } });

    const execResp = vi.fn();
    const isExecAsync = handler(
      {
        type: 'EXEC_DOM_COMMAND',
        command: {
          kind: 'TAG',
          pos: '1',
          type: 'H2',
          attr: '*',
          extract: 'TXT',
          timeoutStepSec: 1,
          highlightElement: false,
          replaySpeed: 'FAST',
        },
      },
      {},
      execResp,
    );
    expect(isExecAsync).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(execResp).toHaveBeenCalledWith({ ok: true, extracted: 'Hello' });

    // Idempotent runtime registration
    const addListener = vi.fn();
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: { onMessage: { addListener } },
    };
    registerContentRuntime();
    registerContentRuntime();
    expect(addListener).toHaveBeenCalledTimes(1);
  });
});
