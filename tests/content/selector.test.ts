import { beforeEach, describe, expect, it } from 'vitest';
import {
  decodeImacrosString,
  encodeImacrosString,
  findMatchingElements,
  findTagElement,
  generateCssSelector,
  generateTagCommand,
  parseAttrConditions,
  parsePos,
  wildcardMatch,
} from '../../src/content/selector';

describe('content/selector', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('encodes and decodes iMacros special whitespace tokens', () => {
    const raw = 'Ada Lovelace\nLine\t2';
    const encoded = encodeImacrosString(raw);
    expect(encoded).toBe('Ada<SP>Lovelace<BR>Line<TAB>2');
    expect(decodeImacrosString(encoded)).toBe(raw);
    expect(decodeImacrosString('Hello<sp>World')).toBe('Hello World');
  });

  it('matches wildcards safely while escaping regex metacharacters', () => {
    expect(wildcardMatch('Submit Order', 'Submit*')).toBe(true);
    expect(wildcardMatch('Submit Order', 'Submit<SP>*')).toBe(true);
    expect(wildcardMatch('price ($19.99) [USD]', 'price ($19.99)*')).toBe(true);
    expect(wildcardMatch('price ($19.99)', 'price ($19X99)')).toBe(false);
    expect(wildcardMatch('Anything', '*')).toBe(true);
    expect(wildcardMatch('CaseCheck', 'casecheck')).toBe(true);
  });

  it('parses ATTR chains joined by && and POS variants', () => {
    expect(parseAttrConditions('ID:email&&CLASS:form-*&&TXT:Sign<SP>In')).toEqual([
      { key: 'ID', pattern: 'email' },
      { key: 'CLASS', pattern: 'form-*' },
      { key: 'TXT', pattern: 'Sign<SP>In' },
    ]);
    expect(parseAttrConditions('*')).toEqual([]);

    expect(parsePos('1')).toEqual({ kind: 'absolute', index: 1 });
    expect(parsePos('-2')).toEqual({ kind: 'fromEnd', index: 2 });
    expect(parsePos('R1')).toEqual({ kind: 'relativeAfter', offset: 1 });
    expect(parsePos('R-2')).toEqual({ kind: 'relativeBefore', offset: 2 });
    expect(() => parsePos('0')).toThrow();
    expect(() => parsePos('R0')).toThrow();
  });

  it('matches TYPE, FORM, ATTR && chains, and POS indexes accurately', () => {
    document.body.innerHTML = `
      <form name="auth" action="/login">
        <input id="email" class="form-control primary" placeholder="Email" />
        <input type="password" id="pass" class="form-control" />
        <button type="submit" class="btn-primary">Sign In Now</button>
      </form>
      <form>
        <input name="custname" />
        <a href="https://example.com/login?next=1">Go Login</a>
        <a href="https://example.com/help">Help</a>
      </form>
      <div data-imacros-overlay="true"><button type="submit">Overlay</button></div>
    `;

    // Default input type is text when omitted
    const email = findTagElement(document, {
      pos: '1',
      type: 'INPUT:TEXT',
      form: 'NAME:auth&&ACTION:*login*',
      attr: 'ID:email&&CLASS:form-*',
    });
    expect(email?.id).toBe('email');

    // FORM=ACTION:* matches <form> even without explicit action attribute
    const custname = findTagElement(document, {
      pos: '1',
      type: 'INPUT:TEXT',
      form: 'ACTION:*',
      attr: 'NAME:custname',
    });
    expect(custname?.getAttribute('name')).toBe('custname');

    // FORM=NOFORMNAME matches forms without a name attribute
    const noFormNameInput = findTagElement(document, {
      pos: '1',
      type: 'INPUT:TEXT',
      form: 'NOFORMNAME',
      attr: '*',
    });
    expect(noFormNameInput?.getAttribute('name')).toBe('custname');

    // Overlay elements are excluded from matches
    const buttons = findMatchingElements(document, { type: 'BUTTON', attr: 'TXT:*' });
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe('Sign In Now');

    // HREF wildcard and negative POS
    const loginLink = findTagElement(document, {
      pos: '1',
      type: 'A',
      attr: 'HREF:*login*',
    });
    expect(loginLink?.textContent).toBe('Go Login');

    const lastLink = findTagElement(document, {
      pos: '-1',
      type: 'A',
      attr: '*',
    });
    expect(lastLink?.textContent).toBe('Help');
  });

  it('supports relative positioning POS=Rn and POS=R-n anchored to last matched element', () => {
    document.body.innerHTML = `
      <div class="wrapper">
        <span class="item">Before 1</span>
        <span class="item">Before 2</span>
        <label id="anchor">Price:</label>
        <span class="item">After 1</span>
        <span class="item">After 2</span>
      </div>
    `;

    const anchor = document.getElementById('anchor');

    const r1 = findTagElement(
      document,
      { pos: 'R1', type: 'SPAN', attr: 'CLASS:item' },
      anchor,
    );
    expect(r1?.textContent).toBe('After 1');

    const r2 = findTagElement(
      document,
      { pos: 'R2', type: 'SPAN', attr: 'CLASS:item' },
      anchor,
    );
    expect(r2?.textContent).toBe('After 2');

    const rMinus1 = findTagElement(
      document,
      { pos: 'R-1', type: 'SPAN', attr: 'CLASS:item' },
      anchor,
    );
    expect(rMinus1?.textContent).toBe('Before 2');

    const rMinus2 = findTagElement(
      document,
      { pos: 'R-2', type: 'SPAN', attr: 'CLASS:item' },
      anchor,
    );
    expect(rMinus2?.textContent).toBe('Before 1');

    // Ancestors containing anchor must not be treated as R-1
    const ancestorMatch = findTagElement(
      document,
      { pos: 'R-1', type: 'DIV', attr: 'CLASS:wrapper' },
      anchor,
    );
    expect(ancestorMatch).toBeNull();
  });

  it('generates clean iMacros TAG commands and CSS selectors', () => {
    document.body.innerHTML = `
      <form id="checkout">
        <input type="text" id="full-name" name="fullName" />
        <input type="radio" name="size" value="small" />
        <input type="radio" name="size" value="medium" />
        <button type="button" data-testid="apply-coupon">Apply</button>
        <button type="button" class="plain-btn">Action</button>
        <button type="button" class="plain-btn">Action</button>
      </form>
    `;

    const nameInput = document.getElementById('full-name')!;
    const nameCmd = generateTagCommand(nameInput, 'Ada<SP>Lovelace');
    expect(nameCmd.command).toBe(
      'TAG POS=1 TYPE=INPUT:TEXT FORM=ID:checkout ATTR=ID:full-name CONTENT=Ada<SP>Lovelace',
    );
    expect(generateCssSelector(nameInput)).toBe('#full-name');

    const mediumRadio = document.querySelector('input[value="medium"]')!;
    const radioCmd = generateTagCommand(mediumRadio, 'YES');
    expect(radioCmd.command).toBe(
      'TAG POS=1 TYPE=INPUT:RADIO FORM=ID:checkout ATTR=NAME:size&&VALUE:medium CONTENT=YES',
    );
    expect(generateCssSelector(mediumRadio)).toBe('input[name="size"][value="medium"]');

    const couponBtn = document.querySelector('[data-testid="apply-coupon"]')!;
    expect(generateTagCommand(couponBtn).command).toBe(
      'TAG POS=1 TYPE=BUTTON FORM=ID:checkout ATTR=DATA-TESTID:apply-coupon',
    );
    expect(generateCssSelector(couponBtn)).toBe('[data-testid="apply-coupon"]');

    const plainBtns = document.querySelectorAll('.plain-btn');
    const secondBtnCmd = generateTagCommand(plainBtns[1]);
    expect(secondBtnCmd.pos).toBe(2);
    expect(secondBtnCmd.command).toBe(
      'TAG POS=2 TYPE=BUTTON FORM=ID:checkout ATTR=TXT:Action',
    );
    const secondCss = generateCssSelector(plainBtns[1]);
    expect(document.querySelectorAll(secondCss)).toHaveLength(1);
    expect(document.querySelector(secondCss)).toBe(plainBtns[1]);
  });
});
