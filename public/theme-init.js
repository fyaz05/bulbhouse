try {
  var t = localStorage.getItem('bulbhouse.theme');
  var light = t === 'light' || (t === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  var meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', light ? 'light' : 'dark');
} catch (e) {}
