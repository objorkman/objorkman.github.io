// Click the empty space to drop a pad. A trace then routes itself to the frame,
// keeping to a grid and never crossing an earlier trace. Refresh to clear.
(() => {
  "use strict";

  const PITCH = 12; // grid spacing, px
  const TURN_COST = 3; // prefer long straight runs
  const HUG_COST = 2; // keep the nodes beside the frame free for later pins
  const PAD = 7;
  const PIN = 5;
  const CORNER = 14; // keep pins this far from the frame's corners
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const SVG = "http://www.w3.org/2000/svg";

  const board = document.querySelector(".board");
  const frame = document.querySelector(".frame");
  const svg = board.appendChild(document.createElementNS(SVG, "svg"));
  const layer = svg.appendChild(document.createElementNS(SVG, "g"));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // Everything is stored relative to the frame's top centre, so the layout
  // stays attached to the frame when the window is resized.
  let origin, box;
  let pads = [];
  const used = new Set();
  const key = (x, y) => x + "," + y;

  function measure() {
    const b = board.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    origin = {
      x: Math.round(f.left - b.left + f.width / 2) + 0.5,
      y: Math.round(f.top - b.top) + 0.5,
    };
    box = {
      left: Math.round(f.left - b.left) + 0.5 - origin.x,
      right: Math.round(f.right - b.left) - 0.5 - origin.x,
      top: 0,
      bottom: Math.round(f.bottom - b.top) - 0.5 - origin.y,
    };
    layer.setAttribute("transform", `translate(${origin.x} ${origin.y})`);
    return {
      x0: Math.ceil((8 - origin.x) / PITCH),
      x1: Math.floor((b.width - 8 - origin.x) / PITCH),
      y0: Math.ceil((8 - origin.y) / PITCH),
      y1: Math.floor((b.height - 8 - origin.y) / PITCH),
    };
  }

  // True for nodes on, inside or uncomfortably close to the frame.
  const inFrame = (x, y, gap = 6) =>
    x * PITCH > box.left - gap && x * PITCH < box.right + gap &&
    y * PITCH > box.top - gap && y * PITCH < box.bottom + gap;

  // Where a trace leaving this node in direction d would meet the frame.
  function pinAt(x, y, d) {
    const [dx, dy] = DIRS[d];
    if (!inFrame(x + dx, y + dy)) return null;
    const px = x * PITCH, py = y * PITCH;
    if (dx) {
      if (py < box.top + CORNER || py > box.bottom - CORNER) return null;
      return [dx > 0 ? box.left : box.right, py];
    }
    if (px < box.left + CORNER || px > box.right - CORNER) return null;
    return [px, dy > 0 ? box.top : box.bottom];
  }

  const toFrame = (x, y) =>
    (Math.max(box.left - x * PITCH, 0, x * PITCH - box.right) +
      Math.max(box.top - y * PITCH, 0, y * PITCH - box.bottom)) / PITCH;

  function push(heap, item) {
    let i = heap.push(item) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= item[0]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = item;
  }

  function pop(heap) {
    const top = heap[0], last = heap.pop();
    const n = heap.length;
    if (n) {
      let i = 0;
      for (let c; (c = 2 * i + 1) < n; i = c) {
        if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c];
      }
      heap[i] = last;
    }
    return top;
  }

  // A* over (node, direction). Returns { nodes, end } or null when boxed in.
  function route(sx, sy, area) {
    const w = area.x1 - area.x0 + 1;
    const id = (x, y, d) => ((y - area.y0) * w + (x - area.x0)) * 4 + d;
    const size = w * (area.y1 - area.y0 + 1) * 4;
    const cost = new Float64Array(size).fill(Infinity);
    const from = new Int32Array(size).fill(-1);
    const done = new Uint8Array(size);
    const heap = [];

    for (let d = 0; d < 4; d++) {
      cost[id(sx, sy, d)] = 0;
      push(heap, [toFrame(sx, sy), sx, sy, d]);
    }

    while (heap.length) {
      const [, x, y, d, end] = pop(heap);
      const here = id(x, y, d);
      if (end) {
        const nodes = [];
        for (let i = here; i !== -1; i = from[i]) {
          const n = i >> 2;
          nodes.unshift([(n % w) + area.x0, Math.floor(n / w) + area.y0]);
        }
        return { nodes, end };
      }
      if (done[here]) continue;
      done[here] = 1;

      for (let nd = 0; nd < 4; nd++) {
        if (nd === (d + 2) % 4 && cost[here]) continue;
        const turn = cost[here] && nd !== d ? TURN_COST : 0;
        const pin = pinAt(x, y, nd);
        if (pin) {
          push(heap, [cost[here] + turn, x, y, d, pin]);
          continue;
        }
        const nx = x + DIRS[nd][0], ny = y + DIRS[nd][1];
        if (nx < area.x0 || nx > area.x1 || ny < area.y0 || ny > area.y1) continue;
        if (inFrame(nx, ny) || used.has(key(nx, ny))) continue;
        const beside = inFrame(nx, ny, 6 + PITCH) && !pinAt(nx, ny, nd);
        const g = cost[here] + 1 + turn + (beside ? HUG_COST : 0);
        const next = id(nx, ny, nd);
        if (g < cost[next]) {
          cost[next] = g;
          from[next] = here;
          push(heap, [g + toFrame(nx, ny), nx, ny, nd]);
        }
      }
    }
    return null;
  }

  function square(cx, cy, size, name) {
    const r = document.createElementNS(SVG, "rect");
    r.setAttribute("x", cx - size / 2);
    r.setAttribute("y", cy - size / 2);
    r.setAttribute("width", size);
    r.setAttribute("height", size);
    r.setAttribute("class", name);
    return layer.appendChild(r);
  }

  // Straight-line corners only, starting at the pad's edge.
  function corners(nodes, end) {
    const pts = nodes.map(([x, y]) => [x * PITCH, y * PITCH]);
    pts.push(end);
    const out = pts.filter((p, i) => {
      const a = pts[i - 1], b = pts[i + 1];
      return !a || !b || !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
    });
    const [p, q] = out;
    out[0] = [p[0] + Math.sign(q[0] - p[0]) * PAD / 2, p[1] + Math.sign(q[1] - p[1]) * PAD / 2];
    return out;
  }

  function place(x, y, area, animate) {
    const found = route(x, y, area);
    const pad = square(x * PITCH, y * PITCH, PAD, "pad");
    if (!found) {
      // No way through: the pad stays unconnected and fades away.
      if (animate && !calm.matches) {
        pad.animate({ opacity: [1, 1, 0] }, 900).onfinish = () => pad.remove();
      } else {
        pad.remove();
      }
      return false;
    }

    found.nodes.forEach(([nx, ny]) => used.add(key(nx, ny)));
    const pts = corners(found.nodes, found.end);
    const trace = document.createElementNS(SVG, "polyline");
    trace.setAttribute("points", pts.join(" "));
    trace.setAttribute("class", "trace");
    layer.insertBefore(trace, layer.firstChild);

    const connect = () => {
      trace.removeAttribute("stroke-dasharray");
      square(found.end[0], found.end[1], PIN, "pin");
    };

    if (animate && !calm.matches) {
      const length = trace.getTotalLength();
      trace.setAttribute("stroke-dasharray", length);
      trace.animate(
        { strokeDashoffset: [length, 0] },
        {
          duration: Math.min(1400, 300 + length * 1.4),
          easing: "cubic-bezier(0.3, 0, 0.2, 1)",
        }
      ).onfinish = () => trace.isConnected && connect();
    } else {
      connect();
    }
    return true;
  }

  // The nearest free grid node to a click, or null if there is none close by.
  function snap(px, py, area) {
    const cx = Math.round(px / PITCH), cy = Math.round(py / PITCH);
    let best = null, least = Infinity;
    for (let y = cy - 2; y <= cy + 2; y++) {
      for (let x = cx - 2; x <= cx + 2; x++) {
        if (x < area.x0 || x > area.x1 || y < area.y0 || y > area.y1) continue;
        if (inFrame(x, y) || used.has(key(x, y))) continue;
        const d = Math.hypot(x * PITCH - px, y * PITCH - py);
        if (d < least) [best, least] = [[x, y], d];
      }
    }
    return best;
  }

  board.addEventListener("click", (event) => {
    const area = measure();
    const b = board.getBoundingClientRect();
    const node = snap(event.clientX - b.left - origin.x, event.clientY - b.top - origin.y, area);
    if (node && place(...node, area, true)) pads.push(node);
  });

  // Quick repeated clicks shouldn't select the text in the frame.
  board.addEventListener("mousedown", (event) => {
    if (event.detail > 1) event.preventDefault();
  });

  // The frame changes shape when the font loads or the phone layout kicks in,
  // so the pads are rerouted to its new edges.
  let shape = "";
  function refit() {
    const area = measure();
    const now = [box.left, box.right, box.bottom].join();
    if (now === shape) return;
    shape = now;
    if (!pads.length) return;
    used.clear();
    layer.replaceChildren();
    pads = pads.filter(([x, y]) =>
      !inFrame(x, y) && !used.has(key(x, y)) &&
      x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1 &&
      place(x, y, area, false));
  }

  new ResizeObserver(refit).observe(frame);
  new ResizeObserver(refit).observe(board);
})();
