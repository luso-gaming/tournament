class InputManager {
    constructor(game) {
        this.game = game;
        this.dragging = false;
        this.dragClone = null;
        this.dockIndex = -1;
        this.originalEl = null;
        this.offsetX = 0;
        this.offsetY = 0;
        this.currentClosest = null; // Track closest slot for highlight

        this.init();
    }

    init() {
        const dockSlots = document.getElementById('dock-slots');

        // --- Mouse ---
        dockSlots.addEventListener('mousedown', (e) => this.handleStart(e));
        document.addEventListener('mousemove', (e) => this.handleMove(e));
        document.addEventListener('mouseup', (e) => this.handleEnd(e));

        // --- Touch ---
        dockSlots.addEventListener('touchstart', (e) => this.handleStart(e), { passive: false });
        document.addEventListener('touchmove', (e) => {
            if (this.dragging) e.preventDefault();
            this.handleMove(e);
        }, { passive: false });
        document.addEventListener('touchend', (e) => this.handleEnd(e));
        document.addEventListener('touchcancel', (e) => this.handleEnd(e));

        console.log('[InputManager] Initialized. Listeners bound.');
    }

    getXY(e) {
        if (e.touches && e.touches.length > 0) {
            return { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
        if (e.changedTouches && e.changedTouches.length > 0) {
            return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
        }
        return { x: e.clientX, y: e.clientY };
    }

    handleStart(e) {
        if (this.game.isProcessing || this.game.hammerMode || this.dragging) return;

        const stack = e.target.closest('.draggable-stack');
        if (!stack) return;

        e.preventDefault();

        this.dragging = true;
        this.dockIndex = parseInt(stack.dataset.dockIndex);
        this.originalEl = stack;

        const rect = stack.getBoundingClientRect();
        const { x, y } = this.getXY(e);

        this.offsetX = x - rect.left;
        this.offsetY = y - rect.top;

        // Create clone for visual dragging
        this.dragClone = stack.cloneNode(true);
        this.dragClone.style.cssText = `
            position: fixed;
            left: ${rect.left}px;
            top: ${rect.top}px;
            width: ${rect.width}px;
            height: ${rect.height + 16}px;
            z-index: 99999;
            pointer-events: none;
            transform: scale(1.15);
            filter: drop-shadow(0 8px 20px rgba(0,0,0,0.6));
            transition: none;
            cursor: grabbing;
        `;
        document.body.appendChild(this.dragClone);

        // Dim original in dock
        this.originalEl.style.opacity = '0.3';

        // Show valid (empty) slots
        this.showValidSlots();
    }

    handleMove(e) {
        if (!this.dragging || !this.dragClone) return;

        const { x, y } = this.getXY(e);

        // Follow pointer, offset up 50px so user can see the drop target
        this.dragClone.style.left = (x - this.offsetX) + 'px';
        this.dragClone.style.top = (y - this.offsetY - 50) + 'px';

        // Update highlight: find closest empty slot and mark it
        const box = this.dragClone.getBoundingClientRect();
        this.updateHighlight(box.left + box.width / 2, box.top + box.height / 2);
    }

    async handleEnd(e) {
        if (!this.dragging) return;
        this.dragging = false;

        // Safely get the clone's position before removing it
        let dropCenterX = 0;
        let dropCenterY = 0;

        if (this.dragClone) {
            const cloneRect = this.dragClone.getBoundingClientRect();
            dropCenterX = cloneRect.left + cloneRect.width / 2;
            dropCenterY = cloneRect.top + cloneRect.height / 2;
            this.dragClone.remove();
            this.dragClone = null;
        } else {
            // Fallback: use event coordinates
            const { x, y } = this.getXY(e);
            dropCenterX = x;
            dropCenterY = y - 50;
        }

        // Clear all highlights
        this.clearHighlights();

        // Find the closest hex-slot by comparing screen distance
        let closestSlot = null;
        let minDist = Infinity;

        document.querySelectorAll('.hex-slot').forEach(slotEl => {
            const r = slotEl.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const dist = Math.hypot(dropCenterX - cx, dropCenterY - cy);
            if (dist < minDist) {
                minDist = dist;
                closestSlot = slotEl;
            }
        });

        let placed = false;

        // Accept drop if within 50px of a slot center
        if (closestSlot && minDist < 50) {
            const q = parseInt(closestSlot.dataset.q);
            const r = parseInt(closestSlot.dataset.r);
            try {
                this.game.dropPoint = { x: dropCenterX, y: dropCenterY };
                placed = await this.game.tryPlaceStack(this.dockIndex, q, r);
            } catch (err) {
                console.error('[InputManager] Error placing stack:', err);
            }
        }

        // Snap back if not placed
        if (!placed && this.originalEl) {
            this.originalEl.style.opacity = '1';
        }

        this.originalEl = null;
        this.dockIndex = -1;
    }

    // --- Drag Highlight Feedback ---

    showValidSlots() {
        document.querySelectorAll('.hex-slot').forEach(slotEl => {
            const q = parseInt(slotEl.dataset.q);
            const r = parseInt(slotEl.dataset.r);
            const slot = this.game.grid.getSlot(q, r);
            if (slot && slot.tiles.length === 0) {
                slotEl.classList.add('slot-valid');
            }
        });
    }

    updateHighlight(pointerX, pointerY) {
        let closestEl = null;
        let minDist = Infinity;

        document.querySelectorAll('.hex-slot.slot-valid').forEach(slotEl => {
            const r = slotEl.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const dist = Math.hypot(pointerX - cx, pointerY - cy);
            if (dist < minDist) {
                minDist = dist;
                closestEl = slotEl;
            }
        });

        // Only highlight if within reasonable range (80px)
        if (minDist >= 50) {
            if (this.currentClosest) {
                this.currentClosest.classList.remove('slot-closest');
                this.currentClosest = null;
            }
            return;
        }

        if (closestEl !== this.currentClosest) {
            if (this.currentClosest) {
                this.currentClosest.classList.remove('slot-closest');
            }
            closestEl.classList.add('slot-closest');
            this.currentClosest = closestEl;
        }
    }

    clearHighlights() {
        document.querySelectorAll('.hex-slot').forEach(slotEl => {
            slotEl.classList.remove('slot-valid', 'slot-closest');
        });
        this.currentClosest = null;
    }
}
