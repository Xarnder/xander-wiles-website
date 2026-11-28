/* Mouse, pen and touch gestures use the same preview coordinates. */
window.BatchPreviewGestures = {
    mount(stage, view) {
        const pointers = new Map();
        let pan = null;
        let pinch = null;
        let comparePointer = null;
        let hadPinch = false;
        let lastTap = null;
        const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        const local = point => {
            const rect = stage.getBoundingClientRect();
            return { x: point.x - rect.left - rect.width / 2, y: point.y - rect.top - rect.height / 2 };
        };
        function startPinch() {
            const [a, b] = [...pointers.values()];
            const current = view.get();
            const middle = local(midpoint(a, b));
            pinch = {
                distance: Math.max(1, distance(a, b)), scale: current.scale,
                anchor: { x: (middle.x - current.offset.x) / current.scale, y: (middle.y - current.offset.y) / current.scale }
            };
            pan = null; comparePointer = null; hadPinch = true; lastTap = null;
        }
        function moveCompare(x) {
            const rect = view.frame().getBoundingClientRect();
            if (rect.width) view.compare(Math.max(0, Math.min(100, (x - rect.left) / rect.width * 100)));
        }
        stage.addEventListener('pointerdown', event => {
            if (!view.enabled() || event.target.closest('button') || (event.pointerType === 'mouse' && event.button !== 0)) return;
            event.preventDefault();
            const point = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
            pointers.set(event.pointerId, point);
            stage.setPointerCapture(event.pointerId);
            if (pointers.size >= 2) { startPinch(); return; }
            const rect = view.frame().getBoundingClientRect();
            const dividerX = rect.left + rect.width * view.comparison() / 100;
            if (view.isComparing() && Math.abs(event.clientX - dividerX) <= 22) {
                comparePointer = event.pointerId;
                moveCompare(event.clientX);
            } else {
                const current = view.get();
                pan = { pointer: event.pointerId, x: event.clientX - current.offset.x, y: event.clientY - current.offset.y };
                if (!current.fitted) stage.classList.add('is-panning');
            }
        });
        stage.addEventListener('pointermove', event => {
            const point = pointers.get(event.pointerId);
            if (!point) return;
            point.x = event.clientX; point.y = event.clientY;
            if (Math.hypot(point.x - point.startX, point.y - point.startY) > 8) point.moved = true;
            if (pinch && pointers.size >= 2) {
                const [a, b] = [...pointers.values()];
                const scale = Math.max(.02, Math.min(8, pinch.scale * distance(a, b) / pinch.distance));
                const middle = local(midpoint(a, b));
                view.set(scale, { x: middle.x - pinch.anchor.x * scale, y: middle.y - pinch.anchor.y * scale });
            } else if (comparePointer === event.pointerId) moveCompare(event.clientX);
            else if (pan?.pointer === event.pointerId && !view.get().fitted) view.set(view.get().scale, { x: event.clientX - pan.x, y: event.clientY - pan.y });
        });
        function end(event) {
            const point = pointers.get(event.pointerId);
            if (!point) return;
            const cancelled = event.type !== 'pointerup';
            const comparison = comparePointer === event.pointerId;
            pointers.delete(event.pointerId);
            if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
            if (pointers.size >= 2) { startPinch(); return; }
            if (pointers.size === 1) {
                const [id, remaining] = [...pointers.entries()][0];
                pinch = null;
                pan = { pointer: id, x: remaining.x - view.get().offset.x, y: remaining.y - view.get().offset.y };
                return;
            }
            if (!cancelled && event.pointerType === 'touch' && !point.moved && !hadPinch && !comparison) {
                const now = performance.now();
                if (lastTap && now - lastTap.time < 300 && distance(lastTap, point) < 24) {
                    view.toggleZoom(); lastTap = null;
                } else lastTap = { x: point.x, y: point.y, time: now };
            } else lastTap = null;
            pinch = pan = comparePointer = null; hadPinch = false;
            stage.classList.remove('is-panning');
        }
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => stage.addEventListener(type, end));
    }
};
