const $ = id => document.getElementById(id);

export class FurnitureCatalogue {
  constructor(onAdd) {
    this.onAdd = onAdd;
    this.items = null;
    this.category = 'All';
    this.adding = false;
    $('catalogue-search').addEventListener('input', () => this.render());
    $('close-catalogue').addEventListener('click', () => $('catalogue-dialog').close());
    $('catalogue-dialog').addEventListener('cancel', event => { if (this.adding) event.preventDefault(); });
    $('catalogue-retry').addEventListener('click', () => this.open());
  }

  async open() {
    if (!$('catalogue-dialog').open) $('catalogue-dialog').showModal();
    if (this.items) { this.render(); return; }
    $('catalogue-status').hidden = false;
    $('catalogue-status').classList.remove('error');
    $('catalogue-status').textContent = 'Opening the furniture catalogue…';
    $('catalogue-retry').hidden = true;
    try {
      const response = await fetch(new URL('furniture/manifest.json', import.meta.url), { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('The catalogue could not be loaded. Please try again.');
      const data = await response.json();
      if (!Array.isArray(data.items) || !data.items.length) throw new Error('The catalogue is empty.');
      this.items = data.items;
      $('catalogue-status').hidden = true;
      this.renderCategories();
      this.render();
    } catch (error) {
      $('catalogue-status').textContent = error.message;
      $('catalogue-status').classList.add('error');
      $('catalogue-retry').hidden = false;
    }
  }

  renderCategories() {
    $('catalogue-categories').replaceChildren();
    for (const category of ['All', ...new Set(this.items.map(item => item.category))]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = category;
      button.setAttribute('aria-pressed', String(category === this.category));
      button.addEventListener('click', () => {
        this.category = category;
        for (const sibling of $('catalogue-categories').children) sibling.setAttribute('aria-pressed', String(sibling === button));
        this.render();
      });
      $('catalogue-categories').append(button);
    }
  }

  render() {
    const list = $('catalogue-items');
    list.replaceChildren();
    const query = $('catalogue-search').value.trim().toLocaleLowerCase();
    const matches = (this.items || []).filter(item => (this.category === 'All' || item.category === this.category) &&
      `${item.name} ${item.category}`.toLocaleLowerCase().includes(query));
    $('catalogue-count').textContent = `${matches.length} item${matches.length === 1 ? '' : 's'}`;
    $('catalogue-empty').hidden = matches.length > 0;
    for (const item of matches) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'furniture-card';
      button.setAttribute('aria-label', `Add ${item.name}`);
      button.disabled = this.adding;
      const image = document.createElement('img');
      image.src = new URL(`furniture/previews/${item.id}.png`, import.meta.url).href;
      image.alt = ''; image.loading = 'lazy'; image.width = 360; image.height = 270;
      const title = document.createElement('span'); title.className = 'furniture-name'; title.textContent = item.name;
      const meta = document.createElement('span'); meta.className = 'furniture-meta';
      meta.textContent = item.dimensions ? `${item.dimensions[0].toFixed(2)} × ${item.dimensions[2].toFixed(2)} m` : item.category;
      const note = document.createElement('span'); note.className = 'furniture-note'; note.textContent = item.note || 'Place on the floor';
      const action = document.createElement('span'); action.className = 'furniture-add'; action.textContent = '＋ Add to room';
      button.append(image, title, meta, note, action);
      button.addEventListener('click', () => this.add(item));
      li.append(button); list.append(li);
    }
  }

  async add(item) {
    if (this.adding) return;
    this.adding = true;
    $('catalogue-dialog').setAttribute('aria-busy', 'true');
    $('catalogue-status').hidden = false;
    $('catalogue-status').classList.remove('error');
    $('catalogue-status').textContent = `Adding ${item.name.toLocaleLowerCase()}…`;
    for (const control of $('catalogue-dialog').querySelectorAll('button, input')) control.disabled = true;
    try {
      await this.onAdd(item);
      $('catalogue-dialog').close();
      $('catalogue-status').hidden = true;
    } catch (error) {
      $('catalogue-status').textContent = `Could not add this item. ${error.message || 'Please try again.'}`;
      $('catalogue-status').classList.add('error');
    } finally {
      this.adding = false;
      $('catalogue-dialog').setAttribute('aria-busy', 'false');
      for (const control of $('catalogue-dialog').querySelectorAll('button, input')) control.disabled = false;
    }
  }
}
