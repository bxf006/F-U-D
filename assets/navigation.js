(() => {
  'use strict';
  // 以此脚本的位置为基准，支持双击 HTML 及部署到任意子目录。
  const root = new URL('../', document.currentScript.src);
  const pagePath = url => url.pathname.replace(/\/index\.html$/, '/');
  const icons = {
    home: '<path d="M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2Z"/>',
    valve: '<path d="m3 10 18 10V10L3 20Zm9 5V7m-4 0h8V3H8Z"/>',
    frequency: '<path d="M2 12h3c3 0 3-8 6-8s2 16 5 16 2-8 5-8h1"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
    close: '<path d="m5 5 14 14M5 19 19 5"/>',
    arrow: '<path d="m9 6 6 6-6 6"/>',
    check: '<path d="m4 12 5 5L20 6"/>'
  };
  const svg = key => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (icons[key] || icons.grid) + '</svg>';
  const dock = document.createElement('div');
  dock.className = 'tool-switcher';
  dock.innerHTML = `
    <button class="switch-trigger" type="button" aria-label="工具菜单" aria-expanded="false"
      aria-controls="switch-panel" title="点击切换工具，可上下拖动">
      <span>${svg('grid')}菜单</span><span>${svg('close')}收起</span>
    </button>
    <nav id="switch-panel" aria-label="工具导航" hidden>
      <strong>工具导航</strong>
    </nav>`;
  const trigger = dock.querySelector('button');
  const panel = dock.querySelector('nav');
  for (const tool of [{ name: '主页', path: 'index.html', icon: 'home' }, ...window.toolCatalog]) {
    const url = new URL(tool.path, root);
    const current = pagePath(url) === pagePath(location);
    const link = document.createElement('a');
    link.href = url.href;
    link.innerHTML = svg(tool.icon) + '<span></span>' + svg(current ? 'check' : 'arrow');
    link.querySelector('span').textContent = tool.name;
    if (current) {
      link.setAttribute('aria-current', 'page');
      // 在当前工具上再次点击只收起菜单，避免清空未保存的输入。
      link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        setOpen(false);
        trigger.focus();
      });
    }
    panel.append(link);
  }
  // 使用工具页标注的分区生成快捷入口。侧栏状态仍由对应工具的按钮管理。
  const sections = [...document.querySelectorAll('[data-hub-section][id]')];
  if (sections.length) {
    const heading = document.createElement('strong');
    heading.className = 'section-heading-label';
    heading.textContent = '本页导航';
    const shortcuts = document.createElement('div');
    shortcuts.className = 'section-links';
    for (const section of sections) {
      const link = document.createElement('a');
      link.href = '#' + section.id;
      link.textContent = section.dataset.hubSection;
      // 复用工具页的模式样式，避免跳转到当前模式下隐藏的图表。
      if (section.dataset.hubLinkClass) link.classList.add(section.dataset.hubLinkClass);
      link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        setOpen(false);
        revealSection(section);
        // 用户从菜单进入参数或历史记录时，同时展开目标面板，其他折叠项保持原状。
        const pane = section.matches('details') ? section : section.firstElementChild;
        if (pane?.matches('details')) pane.open = true;
        if (pane?.matches('[role="button"][aria-controls][aria-expanded="false"]')) pane.click();
      });
      shortcuts.append(link);
    }
    panel.append(heading, shortcuts);
    function revealSection(section) {
      const sidebar = section.closest('[hidden][id]');
      if (!sidebar) return;
      const toggle = document.querySelector('button[aria-controls="' + CSS.escape(sidebar.id) + '"]');
      if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
    }
    const revealHash = () => {
      const section = sections.find(el => '#' + el.id === location.hash);
      if (section) revealSection(section);
    };
    window.addEventListener('hashchange', revealHash);
    document.addEventListener('DOMContentLoaded', revealHash);
  }
  document.body.append(dock);

  function setOpen(open) {
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      positionPanel();
      panel.querySelector('a').focus({ preventScroll: true });
    }
  }

  function positionPanel() {
    const bottom = innerHeight - trigger.getBoundingClientRect().bottom;
    panel.style.bottom = Math.max(12, Math.min(bottom, innerHeight - panel.offsetHeight - 12)) + 'px';
  }

  // 只响应按钮本身的拖动，不接管曲面或页面的指针事件。
  let drag;
  let moved = false;
  function moveTo(top) {
    dock.style.top = Math.max(8, Math.min(top, innerHeight - trigger.offsetHeight - 8)) + 'px';
    dock.style.bottom = 'auto';
  }
  trigger.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    moved = false;
    drag = { id: event.pointerId, y: event.clientY, top: dock.getBoundingClientRect().top };
    trigger.setPointerCapture(event.pointerId);
  });
  trigger.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dy = event.clientY - drag.y;
    if (!moved && Math.abs(dy) < 5) return;
    moved = true;
    setOpen(false);
    moveTo(drag.top + dy);
  });
  trigger.addEventListener('lostpointercapture', () => { drag = null; });
  trigger.addEventListener('click', event => {
    if (moved && event.detail) return;
    setOpen(panel.hidden);
  });
  for (const type of ['pointerdown', 'focusin', 'click']) {
    document.addEventListener(type, event => {
      if (!panel.hidden && !dock.contains(event.target)) setOpen(false);
    });
  }
  document.addEventListener('keydown', event => {
    if (!panel.hidden && event.key === 'Escape') {
      setOpen(false);
      trigger.focus();
    }
  });
  window.addEventListener('resize', () => {
    if (dock.style.top) moveTo(dock.getBoundingClientRect().top);
    if (!panel.hidden) positionPanel();
  });
  window.addEventListener('pagehide', () => setOpen(false));
})();
