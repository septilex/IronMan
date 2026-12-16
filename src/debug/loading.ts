export function loadingScreen() {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;gap:14px;z-index:5000;background:#102130;color:#f6f9ff;font:16px system-ui';
  const bar = document.createElement('progress');
  bar.setAttribute('aria-label','Island loading progress');
  bar.style.cssText = 'width:360px;accent-color:#82d6ff';
  const label = document.createElement('span');
  label.setAttribute('role','status');
  label.textContent = 'Starting renderer';
  panel.append('MANHATTAN',bar,label);
  document.body.append(panel);
  let last = performance.now(), longest = 0, slowest = '', stage = 'Renderer';
  let peakHeap = 0, mapGap = 0, mapEnd = 0;
  function sample() {
    const now = performance.now();
    if (!mapEnd) mapGap = Math.max(mapGap,now-last);
    if (now-last > longest) {
      longest = now-last;
      slowest = stage;
    }
    last = now;
    const heap = (performance as Performance & {memory?: {usedJSHeapSize: number}}).memory;
    if (heap) peakHeap = Math.max(peakHeap,heap.usedJSHeapSize);
    if (panel.isConnected) requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
  async function progress(next: string, done = 0, total = 1) {
    label.textContent = next + (total > 1 ? '   '+done+' / '+total : '');
    bar.max = total;
    bar.value = done;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (next === 'Reflections') mapEnd = performance.now();
    stage = next;
  }
  return {
    progress,
    async retry(message: string) {
      label.textContent = message + ' · Launch blocked. Retrying…';
      bar.removeAttribute('value');
      await new Promise(resolve => setTimeout(resolve,2000));
    },
    finish() {
      panel.remove();
      return 'Ready '+performance.now().toFixed(0)+' ms | gap '+longest.toFixed(1)+' ms ('+slowest+
        ') | peak JS '+(peakHeap ? (peakHeap/2**20).toFixed(1)+' MiB' : 'n/a')+
        ' | map ready '+mapEnd.toFixed(0)+' ms, gap '+mapGap.toFixed(1)+' ms';
    }
  };
}
