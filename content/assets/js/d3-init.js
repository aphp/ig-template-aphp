// AP-HP: zoom and pan for diagrams, with D3.
// Applies to every .svg-container (inline SVG or image) and every Mermaid diagram.
// The content is moved with a CSS transform and never modified, so links keep working.
// d3.min.js is large, so it is loaded only on pages that have a diagram.
(function () {
  const self = document.currentScript;
  const base = self ? self.src.replace(/[^/]*$/, '') : 'assets/js/';
  const MAX_SCALE = 8;
  const STEP = 1.5;
  const PAN = 60;
  const LABELS = {
    fr: {
      region: 'Diagramme zoomable', in: 'Agrandir', out: 'Réduire', reset: 'Réinitialiser', full: 'Plein écran',
      hint: 'Ctrl + molette pour zoomer, glisser pour déplacer'
    },
    en: {
      region: 'Zoomable diagram', in: 'Zoom in', out: 'Zoom out', reset: 'Reset', full: 'Full screen',
      hint: 'Ctrl + wheel to zoom, drag to move'
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    // mermaid-init.js runs first: it has created the .mermaid elements, not yet drawn them
    const contents = [];
    document.querySelectorAll('.svg-container').forEach(function (container) {
      if (container.querySelector('svg, img')) contents.push(prepareContainer(container));
    });
    document.querySelectorAll('.mermaid').forEach(function (diagram) {
      if (!diagram.closest('.svg-container')) contents.push(prepareMermaid(diagram));
    });
    if (!contents.length) return;

    const script = document.createElement('script');
    script.src = base + 'd3.min.js';
    script.onload = function () { contents.forEach(enableZoom); };
    document.head.appendChild(script);
  });

  function prepareContainer(container) {
    const content = document.createElement('div');
    content.className = 'zoom-content';
    while (container.firstChild) content.appendChild(container.firstChild);
    container.appendChild(content);
    content.querySelectorAll('svg:not([viewBox])').forEach(function (svg) {
      const width = parseFloat(svg.getAttribute('width'));
      const height = parseFloat(svg.getAttribute('height'));
      if (width && height) svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    });
    return { container: container, content: content };
  }

  // Moved before Mermaid draws: moving its iframe later would reload it
  function prepareMermaid(diagram) {
    const container = document.createElement('div');
    container.className = 'svg-container zoom-mermaid';
    diagram.parentNode.insertBefore(container, diagram);
    const content = document.createElement('div');
    content.className = 'zoom-content';
    content.appendChild(diagram);
    container.appendChild(content);
    // mermaid-init.js may replace the iframe to fix its links
    new MutationObserver(function () { sizeMermaid(container, diagram); }).observe(diagram, { childList: true, subtree: true });
    return { container: container, content: content };
  }

  // Mermaid gives its iframe the height of the diagram but the width of the page, which cuts
  // a wide diagram. Give it the size of the diagram: the zoom then scales it down to fit.
  function sizeMermaid(container, diagram) {
    const prefix = 'base64,';
    const frame = diagram.querySelector('iframe[src^="data:text/html"]');
    const start = frame ? frame.src.indexOf(prefix) : -1;
    if (start < 0) return;
    const viewBox = /viewBox="([^"]+)"/.exec(atob(frame.src.substring(start + prefix.length)));
    const size = viewBox ? viewBox[1].trim().split(/[\s,]+/).map(Number) : [];
    if (!(size[2] > 0 && size[3] > 0)) return;
    const width = Math.ceil(size[2]);
    const height = Math.ceil(size[3]);
    frame.style.width = width + 'px';
    frame.style.height = height + 'px';
    container.style.aspectRatio = width + ' / ' + height;
    container.style.maxHeight = height + 'px';
  }

  function enableZoom(item) {
    const container = item.container;
    const content = item.content;
    const labels = (document.documentElement.lang || '').toLowerCase().indexOf('fr') === 0 ? LABELS.fr : LABELS.en;
    const selection = d3.select(container);
    // Scale that shows the whole diagram: 1, or less if it is larger than its container
    let fit = 1;

    const zoom = d3.zoom()
      .scaleExtent([1, MAX_SCALE])
      .extent(function () { return [[0, 0], [container.clientWidth, container.clientHeight]]; })
      .filter(function (event) {
        if (event.target.closest('.zoom-controls')) return false;
        // The wheel alone scrolls the page
        if (event.type === 'wheel') return event.ctrlKey || event.metaKey;
        // One finger scrolls the page until the diagram is zoomed
        if (event.type === 'touchstart') return event.touches.length > 1 || isZoomed();
        return !event.ctrlKey && !event.button;
      })
      .wheelDelta(function (event) {
        // Ctrl + wheel sends large steps, a trackpad pinch small ones
        const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
        const pinch = event.deltaMode === 0 && Math.abs(event.deltaY) < 50 ? 10 : 1;
        return -event.deltaY * unit * pinch;
      })
      .on('start', function (event) {
        if (event.sourceEvent && event.sourceEvent.type === 'mousedown') container.classList.add('grabbing');
      })
      .on('zoom', function (event) {
        const t = event.transform;
        content.style.transform = 'translate(' + t.x + 'px,' + t.y + 'px) scale(' + t.k + ')';
        update();
      })
      .on('end', function () { container.classList.remove('grabbing'); });

    function scale() { return d3.zoomTransform(container).k; }
    function isZoomed() { return scale() > fit * 1.001; }
    function zoomBy(factor) { zoom.scaleBy(animate(), factor); }
    function reset() { zoom.scaleTo(animate(), fit); }
    function animate() {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      return selection.transition().duration(still ? 0 : 200);
    }

    const controls = document.createElement('div');
    controls.className = 'zoom-controls';
    function addButton(text, label, action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.addEventListener('click', action);
      controls.appendChild(button);
      return button;
    }
    const zoomIn = addButton('+', labels.in, function () { zoomBy(STEP); });
    const zoomOut = addButton('\u2212', labels.out, function () { zoomBy(1 / STEP); });
    const zoomReset = addButton('\u21BA', labels.reset, reset);
    if (document.fullscreenEnabled) {
      addButton('\u26F6', labels.full, function () {
        if (document.fullscreenElement) document.exitFullscreen();
        else container.requestFullscreen();
      });
    }

    // aria-disabled, not disabled: a disabled button would lose the keyboard focus
    function update() {
      const zoomed = isZoomed();
      container.classList.toggle('zoomed', zoomed);
      zoomIn.setAttribute('aria-disabled', scale() >= MAX_SCALE);
      zoomOut.setAttribute('aria-disabled', !zoomed);
      zoomReset.setAttribute('aria-disabled', !zoomed);
    }

    // Keys act only when the focus is in the diagram; Ctrl + and Ctrl - stay with the browser
    container.addEventListener('keydown', function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const k = scale();
      const moves = { ArrowLeft: [PAN, 0], ArrowRight: [-PAN, 0], ArrowUp: [0, PAN], ArrowDown: [0, -PAN] };
      if (event.key === '+' || event.key === '=') zoomBy(STEP);
      else if (event.key === '-') zoomBy(1 / STEP);
      else if (event.key === '0') reset();
      else if (moves[event.key] && isZoomed()) zoom.translateBy(selection, moves[event.key][0] / k, moves[event.key][1] / k);
      else return;
      event.preventDefault();
    });

    // The size changes with the window, full screen, tabs, and when Mermaid draws
    function resize() {
      const width = content.offsetWidth;
      const height = content.offsetHeight;
      if (!width || !height) return; // hidden tab
      const zoomed = isZoomed();
      fit = Math.min(1, container.clientWidth / width, container.clientHeight / height);
      zoom.scaleExtent([fit, MAX_SCALE]).translateExtent([[0, 0], [width, height]]);
      // Also brings the diagram back inside its new limits, centred when it is smaller
      zoom.scaleTo(selection, zoomed ? Math.max(scale(), fit) : fit);
    }

    container.tabIndex = 0;
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', labels.region);
    content.title = labels.hint;
    container.appendChild(controls);
    selection.call(zoom);
    update();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    observer.observe(content);
  }
})();
