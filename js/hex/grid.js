class Grid {
    constructor(containerId) {
        this.container = document.getElementById(containerId);
        this.slots = new Map(); // key: "q,r", value: slot object
        this.radius = Config.GRID_RADIUS;
        
        this.initGrid();
    }

    initGrid() {
        this.container.innerHTML = '';
        this.slots.clear();
        
        const coords = HexMath.generateGrid(this.radius);
        
        // Calculate container dimensions to center the grid
        let minX = 0, maxX = 0, minY = 0, maxY = 0;
        
        coords.forEach(({q, r}) => {
            const pos = HexMath.axialToPixel(q, r);
            minX = Math.min(minX, pos.x);
            maxX = Math.max(maxX, pos.x);
            minY = Math.min(minY, pos.y);
            maxY = Math.max(maxY, pos.y);
        });
        
        const width = maxX - minX + Config.HEX_WIDTH;
        const height = maxY - minY + Config.HEX_HEIGHT;
        
        this.container.style.width = `${width}px`;
        this.container.style.height = `${height}px`;
        
        // Center offset
        const offsetX = width / 2;
        const offsetY = height / 2;

        coords.forEach(({q, r}) => {
            const pos = HexMath.axialToPixel(q, r);
            const key = `${q},${r}`;
            
            // Create DOM element for the slot
            const slotEl = document.createElement('div');
            slotEl.className = 'hex-slot';
            slotEl.style.left = `${pos.x + offsetX}px`;
            slotEl.style.top = `${pos.y + offsetY}px`;
            slotEl.dataset.q = q;
            slotEl.dataset.r = r;
            
            // Create a container for stacked tiles inside the slot
            const stackEl = document.createElement('div');
            stackEl.className = 'hex-stack';
            slotEl.appendChild(stackEl);
            
            this.container.appendChild(slotEl);
            
            this.slots.set(key, {
                q, r,
                element: slotEl,
                stackElement: stackEl,
                tiles: [] // Array of color strings, index 0 is bottom, last is top
            });
        });
    }

    // The 3D board overrides this with a glide animation
    async dropIn() {}

    getSlot(q, r) {
        return this.slots.get(`${q},${r}`);
    }

    getSlotByElement(element) {
        const q = parseInt(element.dataset.q);
        const r = parseInt(element.dataset.r);
        return this.getSlot(q, r);
    }

    // Attempt to place a dropped stack onto a slot
    placeStack(q, r, newTiles) {
        const slot = this.getSlot(q, r);
        if (!slot || slot.tiles.length > 0) return false; // Must place on empty slot
        
        // Add tiles to the slot's logical array
        slot.tiles = [...newTiles];
        this.renderStack(slot);
        
        return true;
    }

    renderStack(slot) {
        slot.stackElement.innerHTML = '';
        const total = slot.tiles.length;
        slot.tiles.forEach((color, index) => {
            const tile = document.createElement('div');
            tile.className = `hex-tile tile-${color}`;
            // Stack DOWNWARD: top tile (last index) sits at Y=0 (flush with slot),
            // lower tiles are offset downward. This prevents upward overflow into neighbors.
            const stackOffset = (total - 1 - index) * Math.min(Config.TILE_THICKNESS, 48 / total);
            tile.style.transform = `translateY(${stackOffset}px)`;
            // Higher index = higher in visual stack = higher z-index
            tile.style.zIndex = index + 1;
            
            const bot = document.createElement('div'); bot.className = 'hex-bot';
            const mid = document.createElement('div'); mid.className = 'hex-mid';
            const top = document.createElement('div'); top.className = 'hex-top';
            tile.appendChild(bot);
            tile.appendChild(mid);
            tile.appendChild(top);
            
            slot.stackElement.appendChild(tile);

            // Number on the top tile: how many of this colour are on top
            if (index === total - 1) {
                let count = 1;
                while (count < total && slot.tiles[total - 1 - count] === color) count++;
                top.dataset.count = count;
            }
        });
    }

    // Find all matching neighbors for the top color of a slot
    findMatches(q, r) {
        const slot = this.getSlot(q, r);
        if (!slot || slot.tiles.length === 0) return [];
        
        const topColor = slot.tiles[slot.tiles.length - 1];
        const neighbors = HexMath.getNeighbors(q, r);
        const matches = [];
        
        neighbors.forEach(n => {
            const nSlot = this.getSlot(n.q, n.r);
            if (nSlot && nSlot.tiles.length > 0) {
                const nTopColor = nSlot.tiles[nSlot.tiles.length - 1];
                if (nTopColor === topColor) {
                    matches.push(nSlot);
                }
            }
        });
        
        return matches;
    }

    // Logic to move tiles from one slot to another (visuals and logical)
    async transferTiles(sourceSlot, targetSlot) {
        const topColor = sourceSlot.tiles[sourceSlot.tiles.length - 1];
        let tilesToMove = 0;
        
        // Count how many matching tiles are on top of the source stack
        for (let i = sourceSlot.tiles.length - 1; i >= 0; i--) {
            if (sourceSlot.tiles[i] === topColor) {
                tilesToMove++;
            } else {
                break;
            }
        }
        
        // Visual animation of flying tiles
        const animDuration = 400; // slightly longer for the flip effect
        const dx = parseFloat(targetSlot.element.style.left) - parseFloat(sourceSlot.element.style.left);
        const dy = parseFloat(targetSlot.element.style.top) - parseFloat(sourceSlot.element.style.top);
        
        // Adjust translation vector for grid rotation (since slot is counter-rotated)
        const currentRot = window.gameInstance ? window.gameInstance.currentRotation : 0;
        const theta = currentRot * Math.PI / 180;
        const localDx = dx * Math.cos(theta) - dy * Math.sin(theta);
        const localDy = dx * Math.sin(theta) + dy * Math.cos(theta);
        
        const clones = [];
        const sourceTotal = sourceSlot.tiles.length;
        const targetTotal = targetSlot.tiles.length;

        for (let i = 0; i < tilesToMove; i++) {
            const clone = document.createElement('div');
            clone.className = `hex-tile tile-${topColor}`;
            clone.style.position = 'absolute';
            
            // Source position: downward stacking offset
            const sourceIndex = sourceSlot.tiles.length - tilesToMove + i;
            const sourceStackOffset = (sourceTotal - 1 - sourceIndex) * Config.TILE_THICKNESS;

            // Target position after transfer
            const targetIndex = targetTotal + i;
            const targetNewTotal = targetTotal + tilesToMove;
            const targetStackOffset = (targetNewTotal - 1 - targetIndex) * Config.TILE_THICKNESS;
            
            clone.style.transform = `translateY(${sourceStackOffset}px)`;
            clone.style.zIndex = 100 + i;
            
            const bot = document.createElement('div'); bot.className = 'hex-bot';
            const mid = document.createElement('div'); mid.className = 'hex-mid';
            const top = document.createElement('div'); top.className = 'hex-top';
            clone.appendChild(bot);
            clone.appendChild(mid);
            clone.appendChild(top);
            
            sourceSlot.stackElement.appendChild(clone);
            clones.push({ element: clone, targetStackOffset });
        }
        
        // We also want to hide the original tiles being moved right away
        // by popping them logically and re-rendering the source stack
        for (let i = 0; i < tilesToMove; i++) {
            sourceSlot.tiles.pop();
        }
        this.renderStack(sourceSlot);
        
        // Re-append clones since renderStack cleared the stackElement
        clones.forEach(c => sourceSlot.stackElement.appendChild(c.element));
        
        // Draw the flying tiles above every other cell
        sourceSlot.element.style.zIndex = 60;

        // Divide by the stack's CSS scale so tiles land exactly on the target
        const tx = localDx / 0.86;
        const ty = localDy / 0.86;
        const length = Math.hypot(tx, ty);
        // Flip around the axis at right angles to the direction of travel
        const axis = `${-ty / length}, ${tx / length}, 0`;
        const lift = 70;

        // One tile at a time, top tile first: up, over and down
        const flights = [...clones].reverse().map((c, idx) => {
            const from = c.element.style.transform.match(/-?[\d.]+/)[0];
            const to = c.targetStackOffset;
            const pose = (x, y, angle) =>
                `translate(${x}px, ${y}px) perspective(600px) rotate3d(${axis}, ${angle}deg)`;
            c.element.style.zIndex = 100 + clones.length - idx;
            const flight = c.element.animate([
                { transform: pose(0, Number(from), 0) },
                { transform: pose(tx / 2, ty / 2 - lift, 90), zIndex: 200 },
                { transform: pose(tx, ty + to, 180), zIndex: 200 + idx }
            ], { duration: animDuration, delay: idx * 90, easing: 'ease-in-out', fill: 'forwards' });
            return flight.finished;
        });

        await Promise.all(flights);
        sourceSlot.element.style.zIndex = '';
        
        // Complete logical transfer and render target
        for (let i = 0; i < tilesToMove; i++) {
            targetSlot.tiles.push(topColor);
        }
        
        clones.forEach(c => c.element.remove());
        this.renderStack(targetSlot);
    }

    async clearStack(slot, count) {
        Array.from(slot.stackElement.children).slice(-count)
            .forEach(child => child.classList.add('blast-anim'));
        await new Promise(resolve => setTimeout(resolve, 400));
        slot.tiles.splice(-count);
        this.renderStack(slot);
    }

    isFull() {
        // If all slots have tiles
        for (let [key, slot] of this.slots.entries()) {
            if (slot.tiles.length === 0) return false;
        }
        return true;
    }
}