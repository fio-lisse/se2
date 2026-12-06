// Dit gebeurt in de head, vóór de browser de gedeelde stylesheet toepast.
document.documentElement.classList.add('js');
const issueProgressKey = 'se2-issues-progress';
const siteReleaseUrl = document.currentScript?.src && new URL('site-versie.json', document.currentScript.src);

async function checkSiteRelease() {
  const footer = document.querySelector('footer[data-broncommit]');
  if (!footer || !siteReleaseUrl || !/^https?:$/.test(location.protocol)) return;
  let release;
  try {
    const response = await fetch(siteReleaseUrl, {cache: 'no-store'});
    if (!response.ok) return;
    release = await response.json();
  } catch { return; }
  document.getElementById('versie-melding')?.remove();
  if (!/^[0-9a-f]{40}$/.test(release?.sha) ||
      (release.sha === footer.dataset.broncommit && release.version === footer.textContent)) return;
  const notice = document.createElement('p');
  notice.id = 'versie-melding';
  notice.className = 'meta';
  notice.setAttribute('role', 'status');
  const link = document.createElement('a');
  const destination = new URL(location.href);
  destination.searchParams.set('v', release.sha);
  link.href = destination.href;
  link.textContent = 'Opnieuw laden';
  link.addEventListener('click', () => {
    const ticket = document.querySelector('.matrix-choice[aria-expanded="true"]');
    if (ticket) link.hash = ticket.id;
  });
  notice.append('Er staat een andere versie klaar. ', link);
  document.querySelector('nav.documenten')?.after(notice);
}

document.addEventListener('DOMContentLoaded', checkSiteRelease);
window.addEventListener('pageshow', event => { if (event.persisted) void checkSiteRelease(); });

document.addEventListener('DOMContentLoaded', () => {
  const timer = document.getElementById('inleverafteller');
  if (!timer) return;
  const deadline = Date.parse(document.getElementById('inleverdeadline').dateTime);
  const minute = 60_000;

  function update() {
    const remaining = deadline - Date.now();
    const minutes = Math.ceil(remaining / minute);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    timer.textContent = remaining <= 0 ? 'Deadline verstreken'
      : hours >= 24 || !rest ? `Nog ${hours} uur`
      : hours ? `Nog ${hours} uur en ${rest} min` : `Nog ${minutes} min`;
    if (remaining > 0) setTimeout(update, remaining % minute || minute);
  }

  update();
  timer.hidden = false;
});

(() => {
  const key = 'se2-thema';
  const root = document.documentElement;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let radios = [];

  function updateRadios() {
    const choice = radios.find(radio => radio.value === root.dataset.theme);
    const fallback = radios.find(radio => radio.value === (dark.matches ? 'middernacht' : 'daglicht'));
    if (choice || fallback) (choice || fallback).checked = true;
  }

  function restoreTheme() {
    try {
      const saved = localStorage.getItem(key);
      if (saved) root.dataset.theme = saved;
      else delete root.dataset.theme;
    } catch { /* Bij geblokkeerde opslag geldt de systeemvoorkeur. */ }
    updateRadios();
  }

  restoreTheme();
  window.addEventListener('pageshow', restoreTheme);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restoreTheme();
  });
  dark.addEventListener('change', updateRadios);
  document.addEventListener('DOMContentLoaded', () => {
    radios = [...document.querySelectorAll('.themes input[name="se2-theme"]')];
    updateRadios();
    for (const radio of radios) {
      radio.addEventListener('change', () => {
        root.dataset.theme = radio.value;
        try { localStorage.setItem(key, radio.value); } catch { /* De keuze werkt op deze pagina. */ }
      });
    }
  });
})();

function anchorTarget(hash) {
  if (!hash) return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

function openAnchor(hash) {
  const target = anchorTarget(hash);
  if (!target) return;
  for (let parent = target.closest('details'); parent; parent = parent.parentElement.closest('details')) {
    parent.open = true;
  }
  target.scrollIntoView();
}

function isInlineGlossaryLink(link) {
  return !link.hasAttribute('data-glossary-page') &&
    link.hash && link.origin === location.origin && /^https?:$/.test(link.protocol) &&
    link.pathname !== location.pathname && link.pathname.endsWith('/kennisbank.html');
}

const glossary = (() => {
  let active = null;
  let overlay = null;
  let latestRequest = 0;
  let catalog = null;
  let failure = null;
  const overlayPrefix = 'inline-begrip-';
  const cardFor = panel => document.querySelector(`.begripkaart[aria-controls="${CSS.escape(panel.id)}"]`);
  const panelFor = target => target?.closest('dialog.begrip-paneel');
  const issue = new URLSearchParams(location.search).get('issue');

  function hide() {
    if (!active) return;
    const panel = active;
    active = null;
    panel.close();
    if (panel.hasAttribute('data-inline-glossary')) {
      panel.remove();
      return;
    }
    const card = cardFor(panel);
    card?.setAttribute('aria-expanded', 'false');
    card?.focus({preventScroll: true});
  }

  function show(panel, target) {
    if (panel !== active) {
      hide();
      if (panel) {
        active = panel;
        const back = panel.querySelector('[data-back-to-issues]');
        if (back && /^[A-P]$/.test(issue ?? '')) back.hash = 'ticket-' + issue.toLowerCase();
        panel.showModal();
        cardFor(panel)?.setAttribute('aria-expanded', 'true');
      }
    }
    if (!panel) return false;
    const content = panel.querySelector('.begrip-paneel-inhoud');
    content.scrollTop = content.contains(target)
      ? content.scrollTop + target.getBoundingClientRect().top - content.getBoundingClientRect().top
      : 0;
    return true;
  }

  function sync() {
    if (overlay) return true;
    const target = anchorTarget(location.hash);
    return show(panelFor(target), target);
  }

  function loadCatalog(url) {
    const address = new URL(url.pathname, url.origin);
    const commit = document.querySelector('footer[data-broncommit]')?.dataset.broncommit;
    if (commit) address.searchParams.set('v', commit);
    catalog ??= fetch(address, {cache: 'no-cache'}).then(async response => {
      if (!response.ok) throw new Error('Kennisbank niet bereikbaar');
      const source = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (commit && source.querySelector('footer[data-broncommit]')?.dataset.broncommit !== commit) {
        void checkSiteRelease();
      }
      return {address, source};
    }).catch(error => {
      catalog = null;
      throw error;
    });
    return catalog;
  }

  function inlinePanel(source, address) {
    const panel = document.importNode(source, true);
    panel.setAttribute('data-inline-glossary', '');
    panel.querySelector('[data-back-to-issues]')?.remove();
    panel.id = overlayPrefix + panel.id;
    for (const anchor of panel.querySelectorAll('[id]')) anchor.id = overlayPrefix + anchor.id;
    for (const element of [panel, ...panel.querySelectorAll('*')]) {
      for (const attribute of ['href', 'src']) {
        const value = element.getAttribute(attribute);
        if (value) element.setAttribute(attribute, new URL(value, address).href);
      }
      for (const attribute of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
        const value = element.getAttribute(attribute);
        if (value) element.setAttribute(attribute, value.split(/\s+/).map(id => overlayPrefix + id).join(' '));
      }
    }
    return panel;
  }

  async function openInline(link) {
    const request = ++latestRequest;
    const position = overlay ?? {trigger: link, x: scrollX, y: scrollY};
    const url = new URL(link.href);
    failure?.remove();
    try {
      const {address, source} = await loadCatalog(url);
      if (request !== latestRequest || !position.trigger.isConnected) return;
      const target = source.getElementById(decodeURIComponent(url.hash.slice(1)));
      const concept = panelFor(target);
      if (!concept) throw new Error('Begrip niet gevonden');
      const panel = active?.id === overlayPrefix + concept.id ? active : inlinePanel(concept, address);
      if (!panel.isConnected) {
        document.querySelector('main').append(panel);
        mountCopyControls(panel);
      }
      overlay = position;
      show(panel, panel.querySelector('#' + CSS.escape(overlayPrefix + target.id)));
    } catch {
      if (request !== latestRequest || !link.isConnected) return;
      failure = document.createElement('span');
      failure.setAttribute('role', 'status');
      failure.className = 'begrip-fout';
      const direct = document.createElement('a');
      direct.href = url.href;
      direct.setAttribute('data-glossary-page', '');
      direct.textContent = 'Open het begrip in de Kennisbank';
      failure.append('Het uitlegvenster kon niet worden geladen. ', direct);
      const line = link.closest('.value, p');
      if (line) line.after(failure);
      else link.parentElement.append(failure);
    }
  }

  function close() {
    if (overlay) {
      const {trigger, x, y} = overlay;
      overlay = null;
      latestRequest++;
      hide();
      trigger.focus({preventScroll: true});
      window.scrollTo({left: x, top: y, behavior: 'instant'});
    } else if (history.state?.se2Glossary) {
      history.back();
    } else {
      history.replaceState(history.state, '', location.pathname + location.search);
      hide();
    }
  }

  document.addEventListener('cancel', event => {
    if (event.target !== active) return;
    event.preventDefault();
    close();
  }, true);
  document.addEventListener('click', event => {
    if (event.target.closest('[data-close-glossary]')) {
      close();
      return;
    }
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (isInlineGlossaryLink(link)) {
      event.preventDefault();
      void openInline(link);
      return;
    }
    if (!link.getAttribute('href').startsWith('#')) return;
    const target = anchorTarget(link.hash);
    if (!panelFor(target)) {
      if (link.hash === location.hash) openAnchor(location.hash);
      return;
    }
    event.preventDefault();
    if (!active) history.pushState({se2Glossary: true}, '', link.hash);
    else history.replaceState(history.state, '', link.hash);
    sync();
  });

  return {sync};
})();

window.addEventListener('popstate', glossary.sync);
window.addEventListener('hashchange', () => {
  if (!glossary.sync()) openAnchor(location.hash);
});
document.addEventListener('DOMContentLoaded', () => {
  if (!glossary.sync()) openAnchor(location.hash);
});

// Gedeelde kopieerknoppen voor tekst, code en afbeeldingen.
const mountCopyControls = (() => {
  const icons = {
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    success: '<path d="m5 12 4 4L19 6"/>',
    download: '<path d="M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4"/>'
  };
  const controls = new WeakMap();

  function icon(shape) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shape + '</svg>';
  }

  function prepare(button, source, label, filename, image = false) {
    if (controls.has(button)) return;
    button.classList.add('copy-button');
    const labels = {copy: label, success: 'Gekopieerd',
      download: source.classList.contains('mermaid') ? 'Download Mermaid-code' : 'Download'};
    for (const [state, text] of Object.entries(labels)) {
      const face = document.createElement('span');
      face.className = 'copy-face';
      face.dataset.face = state;
      face.innerHTML = icon(icons[state]);
      face.append(text);
      button.append(face);
    }
    const mail = source instanceof HTMLIFrameElement;
    const mime = image ? 'image/png' : mail ? 'text/html' : null;
    const state = mime && (!navigator.clipboard?.write || !window.ClipboardItem ||
      ClipboardItem.supports?.(mime) === false) ? 'download' : 'copy';
    const control = {source, filename, image, mail, labels, pending: false};
    controls.set(button, control);
    show(button, control, state);
  }

  function show(button, control, state) {
    clearTimeout(control.timer);
    button.dataset.copyState = state;
    const label = control.labels[state];
    button.setAttribute('aria-label', control.image && state !== 'success' ? label + ' afbeelding' : label);
    if (state === 'success') {
      control.timer = setTimeout(() => show(button, control, 'copy'), 1600);
    }
  }

  function setExternalLinkTargets(scope) {
    for (const link of scope.querySelectorAll('a[href]')) {
      if (isInlineGlossaryLink(link)) link.setAttribute('aria-haspopup', 'dialog');
      if (!['http:', 'https:'].includes(link.protocol) || link.origin === location.origin) continue;
      link.target = '_blank';
      link.relList.add('noopener', 'noreferrer');
    }
  }

  function mount(main) {
    for (const button of main.querySelectorAll('[data-copy-mail]')) {
      const frame = document.getElementById(button.dataset.copyMail);
      button.replaceChildren();
      prepare(button, frame, 'Kopieer mail', 'voorbeeldbeoordeling.html');
      function fit() {
        const doc = frame.contentDocument;
        const mail = doc.querySelector('.mail');
        if (!mail) return;
        const size = () => {
          const margin = parseFloat(doc.defaultView.getComputedStyle(doc.body).marginBottom);
          frame.height = Math.ceil(mail.getBoundingClientRect().bottom + margin);
        };
        new ResizeObserver(size).observe(mail);
        size();
        button.disabled = false;
      }
      button.disabled = true;
      frame.addEventListener('load', fit);
      fit();
    }
    for (const button of main.querySelectorAll('.ticket-copy [data-copy]')) {
      if (controls.has(button)) continue;
      const label = button.textContent;
      button.replaceChildren();
      prepare(button, button.closest('.copy-card').querySelector('.copy-content'), label,
        button.dataset.copy === 'gemini' ? 'gemini-hulpvraag.txt' : button.dataset.copy + '.md');
    }
    for (const source of main.querySelectorAll('pre:not(.b01-comment-source), img.inhoudsbeeld:not(.begripkaart-beeld), img.b01-balletje')) {
      if (source.parentElement.classList.contains('copy-target')) continue;
      const image = source instanceof HTMLImageElement;
      const markdown = source.classList.contains('markdown');
      const mermaid = source.classList.contains('mermaid');
      const frame = document.createElement(image ? 'span' : 'div');
      frame.className = 'copy-target ' + (image ? 'copy-image' : 'copy-card copy-code');
      if (!image) source.classList.add('copy-content');
      if (source.classList.contains('b01-balletje')) frame.classList.add('copy-ball');
      source.before(frame);
      const toolbar = document.createElement('span');
      toolbar.className = 'copy-toolbar';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button-secondary';
      toolbar.append(button);
      frame.append(toolbar, source);
      const label = image ? 'Kopieer' : mermaid ? 'Kopieer Mermaid-code' : markdown ? 'Kopieer Markdown' : 'Kopieer code';
      const filename = mermaid ? 'voorbeeld-mermaid.md' : markdown ? 'voorbeeld.md' : 'code.txt';
      prepare(button, source, label, filename, image);
    }
  }

  function toPng(image) {
    return image.decode().then(() => {
      const canvas = document.createElement('canvas');
      const edge = Math.max(image.naturalWidth, image.naturalHeight);
      if (!edge) throw new Error('Afbeelding niet beschikbaar');
      const scale = Math.min(2400 / edge, Math.max(1, 2 * image.clientWidth / image.naturalWidth));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG niet beschikbaar')), 'image/png');
      });
    });
  }

  function save(url, filename) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    save(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function download(control, value) {
    if (control.mail) {
      saveBlob(new Blob([mailContents(control.source).html], {type: 'text/html;charset=utf-8'}), control.filename);
      return;
    }
    if (!control.image) {
      saveBlob(new Blob([value], {type: 'text/plain;charset=utf-8'}), control.filename);
      return;
    }
    const url = control.source.currentSrc || control.source.src;
    const filename = decodeURIComponent(new URL(url).pathname.split('/').pop()) || 'afbeelding.svg';
    try {
      saveBlob(await toPng(control.source), filename.replace(/\.[^.]+$/, '') + '.png');
    } catch {
      save(url, filename);
    }
  }

  function mailContents(frame) {
    const doc = frame.contentDocument;
    const mail = doc.querySelector('.mail');
    const wrap = doc.createElement('div');
    const clone = mail.cloneNode(true);
    wrap.append(clone);
    // Rich-text editors may discard a stylesheet. Inline the existing desktop rules for copying.
    const originals = [doc.body, mail, ...mail.querySelectorAll('*')];
    const copies = [wrap, clone, ...clone.querySelectorAll('*')];
    const rules = [...doc.styleSheets[0].cssRules].filter(rule => rule.type === CSSRule.STYLE_RULE);
    for (const [i, original] of originals.entries()) {
      for (const rule of rules) {
        if (original.matches(rule.selectorText)) {
          for (const property of rule.style) {
            copies[i].style.setProperty(property, rule.style.getPropertyValue(property));
          }
        }
      }
    }
    return {html: wrap.outerHTML, text: mail.innerText};
  }

  function legacyCopy(value, button) {
    const field = document.createElement('textarea');
    field.className = 'copy-buffer';
    field.value = value;
    field.readOnly = true;
    (button.closest('dialog') ?? document.body).append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      button.focus({preventScroll: true});
    }
  }

  document.addEventListener('click', async event => {
    const button = event.target.closest('.copy-button');
    const control = controls.get(button);
    if (!control || control.pending) return;
    control.pending = true;
    const value = control.image ? '' : (control.source.value ?? control.source.textContent);
    try {
      if (button.dataset.copyState === 'download') {
        await download(control, value);
        return;
      }
      if (control.image) {
        // Start the clipboard write during the click, while canvas conversion runs.
        const png = toPng(control.source);
        // Some browsers refuse the write without consuming the promised blob.
        png.catch(() => {});
        await navigator.clipboard.write([new ClipboardItem({'image/png': png})]);
      } else if (control.mail) {
        const {html, text} = mailContents(control.source);
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], {type: 'text/html'}),
          'text/plain': new Blob([text], {type: 'text/plain'})
        })]);
      } else {
        try {
          await navigator.clipboard.writeText(value);
        } catch {
          if (!legacyCopy(value, button)) throw new Error('Klembord niet beschikbaar');
        }
      }
      show(button, control, 'success');
    } catch {
      show(button, control, 'download');
    } finally {
      control.pending = false;
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    setExternalLinkTargets(document);
    if (!document.body.matches('.se2, .issues')) return;
    const main = document.querySelector('main');
    mount(main);
    const stage = main.querySelector('#stagebody');
    if (stage) {
      new MutationObserver(() => {
        setExternalLinkTargets(stage);
        mount(stage);
      }).observe(stage, {childList: true});
    }
  });
  return scope => {
    setExternalLinkTargets(scope);
    mount(scope);
  };
})();
