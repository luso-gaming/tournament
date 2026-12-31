class UI {
    constructor() {
        this.scoreDisplay = document.getElementById('score-display');
        this.coinDisplay = document.getElementById('coin-display');
        this.floatingTextContainer = document.getElementById('floating-text-container');
        this.gameOverOverlay = document.getElementById('game-over-overlay');
        this.finalScoreDisplay = document.getElementById('final-score');
        
        this.score = 0;
        this.coins = 0;
        this.best = Number(localStorage.getItem('hexaPuzzleBest')) || 0;
    }

    updateScore(amount) {
        this.score += amount;
        this.scoreDisplay.innerText = this.score;
        if (this.score > this.best) {
            this.best = this.score;
            localStorage.setItem('hexaPuzzleBest', this.best);
        }
        // Bounce animation on score change
        this.scoreDisplay.style.transform = 'scale(1.3)';
        setTimeout(() => { this.scoreDisplay.style.transform = 'scale(1)'; }, 200);
    }

    updateCoins(amount) {
        this.coins += amount;
        this.coinDisplay.innerText = this.coins;
        // Bounce animation on coin change
        this.coinDisplay.style.transform = 'scale(1.3)';
        setTimeout(() => { this.coinDisplay.style.transform = 'scale(1)'; }, 200);
    }

    showFloatingText(x, y, text) {
        const el = document.createElement('div');
        el.className = 'floating-text';
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        el.innerText = text;
        
        this.floatingTextContainer.appendChild(el);
        
        // Remove after animation completes (1s)
        setTimeout(() => {
            if (el.parentNode) {
                el.parentNode.removeChild(el);
            }
        }, 1000);
    }

    showToast(message) {
        // Simple toast notification at top center
        const toast = document.createElement('div');
        toast.className = 'toast-notification';
        toast.innerText = message;
        document.body.appendChild(toast);
        
        // Trigger animation
        requestAnimationFrame(() => {
            toast.classList.add('show');
        });
        
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        }, 1500);
    }

    showGameOver() {
        this.finalScoreDisplay.innerText = this.score;
        this.gameOverOverlay.classList.remove('hidden');
    }

    hideGameOver() {
        this.gameOverOverlay.classList.add('hidden');
    }

    reset() {
        this.score = 0;
        this.coins = 0;
        this.scoreDisplay.innerText = '0';
        this.coinDisplay.innerText = '0';
        this.hideGameOver();
    }

    // Generate a random stack to place in the dock
    generateRandomStack() {
        // Random number of tiles between 1 and 4
        const numTiles = Math.floor(Math.random() * 4) + 1;
        const unlocked = Math.min(Config.COLORS.length,
            Config.START_COLORS + Math.floor(this.score / Config.SCORE_PER_NEW_COLOR));
        const pick = () => Config.COLORS[Math.floor(Math.random() * unlocked)];
        // At most two colour groups, so same colours sit together
        const split = Math.floor(Math.random() * numTiles);
        const lower = pick(), upper = pick();
        return Array.from({ length: numTiles }, (_, i) => i < split ? lower : upper);
    }

    // Fill empty dock slots
    populateDock(dockState) {
        // Refill any empty slot individually
        for (let i = 0; i < 3; i++) {
            if (dockState[i] === null) {
                dockState[i] = this.generateRandomStack();
                this.renderDockSlot(i, dockState[i]);
            }
        }
    }

    renderDockSlot(index, stackData) {
        const slotEl = document.getElementById(`dock-${index}`);
        slotEl.innerHTML = '';
        
        if (!stackData) return;

        const draggableEl = document.createElement('div');
        draggableEl.className = 'draggable-stack hex-stack';
        draggableEl.dataset.dockIndex = index;

        const total = stackData.length;
        stackData.forEach((color, i) => {
            const tile = document.createElement('div');
            tile.className = `hex-tile tile-${color}`;
            // Top tile (last index) at Y=0, lower tiles offset downward
            const stackOffset = (total - 1 - i) * Config.TILE_THICKNESS;
            tile.style.transform = `translateY(${stackOffset}px)`;
            tile.style.zIndex = i + 1;
            
            const bot = document.createElement('div'); bot.className = 'hex-bot';
            const mid = document.createElement('div'); mid.className = 'hex-mid';
            const top = document.createElement('div'); top.className = 'hex-top';
            tile.appendChild(bot);
            tile.appendChild(mid);
            tile.appendChild(top);
            
            // Number on the top tile: how many of this colour are on top
            if (i === total - 1) {
                let count = 1;
                while (count < total && stackData[total - 1 - count] === color) count++;
                top.dataset.count = count;
            }

            draggableEl.appendChild(tile);
        });

        slotEl.appendChild(draggableEl);
    }
}