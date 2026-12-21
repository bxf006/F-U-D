(() => {
  const search = document.querySelector('input[type="search"]');
  const gallery = document.querySelector('#tools');
  const template = document.querySelector('#card');
  const views = document.querySelectorAll('.views button');
  const guide = document.querySelector('#guide');
  const normalize = text => text.toLowerCase().replace(/\s+/g, '');

  const cards = window.toolCatalog.map(tool => {
    const card = template.content.firstElementChild.cloneNode(true);
    card.href = tool.path;
    card.setAttribute('aria-label', tool.name);
    card.dataset.color = tool.color || 'blue';
    const art = card.querySelector('.art');
    if (tool.image) {
      const image = new Image();
      image.alt = '';
      image.addEventListener('error', () => image.remove());
      image.src = tool.image;
      art.append(image);
    }
    card.querySelector('h2').textContent = tool.name;
    card.querySelector('p').textContent = tool.description;
    const tags = tool.tags || [];
    for (const tag of tags) {
      const label = document.createElement('span');
      label.textContent = tag;
      card.querySelector('.tags').append(label);
    }
    gallery.append(card);
    return { card, text: normalize([tool.name, tool.description, ...tags, tool.keywords].join(' ')) };
  });

  function filter() {
    const terms = search.value.toLowerCase().trim().split(/\s+/);
    let total = 0;
    for (const { card, text } of cards) {
      card.hidden = !terms.every(term => text.includes(term));
      if (!card.hidden) total++;
    }
    document.querySelector('#count').textContent = total;
    document.querySelector('#results').textContent = '找到 ' + total + ' 个工具';
    document.querySelector('.empty').hidden = total > 0;
  }

  function changeLayout(layout) {
    gallery.dataset.layout = layout;
    views.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.layout === layout)));
  }
  for (const button of views) {
    button.addEventListener('click', () => {
      changeLayout(button.dataset.layout);
      try { localStorage.setItem('control-tools.layout', button.dataset.layout); } catch {}
    });
  }
  try {
    if (localStorage.getItem('control-tools.layout') === 'list') changeLayout('list');
  } catch {}
  search.addEventListener('input', filter);
  window.addEventListener('pageshow', filter);
  document.querySelector('.empty button').addEventListener('click', () => {
    search.value = '';
    filter();
    search.focus();
  });
  document.querySelector('.help-button').addEventListener('click', () => guide.showModal());
  guide.addEventListener('click', event => {
    if (event.target !== guide) return;
    const { left, right, top, bottom } = guide.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) guide.close();
  });
  filter();
})();
