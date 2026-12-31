class Game {
    constructor() {
        this.grid = new (window.THREE ? Grid3D : Grid)('grid-container');
        this.ui = new UI();
        this.inputManager = new InputManager(this);
        
        this.dockState = [null, null, null];
        this.isProcessing = false; // Lock input during animations
        this.currentRotation = 0;
        this.hammerMode = false;
        this.clears = 0;
        
        this.bindButtons();
        this.loadOrStart();
        this.fitBoard();
        window.addEventListener('resize', () => this.fitBoard());
    }

    bindButtons() {
        document.getElementById('btn-restart').addEventListener('click', () => this.restart());
        document.getElementById('btn-play-again').addEventListener('click', () => this.restart());
        document.getElementById('btn-audio').addEventListener('click', (e) => {
            const enabled = audioManager.toggle();
            e.target.textContent = enabled ? '🔊' : '🔇';
            e.target.style.opacity = enabled ? '1' : '0.5';
        });
        document.getElementById('btn-save-exit').addEventListener('click', () => {
            this.saveGame();
            this.ui.showToast('Game saved!');
        });

        document.getElementById('btn-use-coins').addEventListener('click', () => {
            this.showFullPopup(false);
            this.setHammer(true);
            this.ui.showToast('Tap a stack to remove it');
        });
        document.getElementById('btn-full-restart').addEventListener('click', () => this.restart());
        document.getElementById('btn-continue').addEventListener('click', () => this.hideLevelPopup());
        document.getElementById('btn-hammer').addEventListener('click', () => this.toggleHammer());
        document.getElementById('btn-refresh').addEventListener('click', () => this.refreshDock());
        document.getElementById('grid-container').addEventListener('click', (e) => this.useHammer(e));
    }

    // Shrink the board when the screen is too small for it
    fitBoard() {
        const area = document.getElementById('game-area');
        const board = document.getElementById('grid-container');
        const scale = Math.min(1,
            area.clientWidth / board.offsetWidth,
            area.clientHeight / board.offsetHeight);
        board.style.transform = `scale(${scale})`;
    }

    // Full board: offer the hammer if the player can pay, else game over
    handleFullBoard() {
        if (this.ui.coins >= Config.HAMMER_COST) {
            this.showFullPopup(true);
            return;
        }
        audioManager.play('error');
        this.ui.showGameOver();
        localStorage.removeItem('hexaPuzzleSave');
    }

    showFullPopup(show) {
        document.getElementById('board-full-overlay').classList.toggle('hidden', !show);
    }

    showLevelPopup() {
        const n = this.completedLevel;
        if (!n) return;
        this.completedLevel = null;
        document.getElementById('level-title').textContent = `Level ${n} Clear!`;
        document.getElementById('level-reward').textContent =
            `You have earned ${n * 2} coins.`;
        document.getElementById('level-overlay').classList.remove('hidden');
    }

    hideLevelPopup() {
        this.completedLevel = null;
        document.getElementById('level-overlay').classList.add('hidden');
    }

    // --- Power-ups ---
    setHammer(on) {
        this.hammerMode = on;
        document.getElementById('btn-hammer').classList.toggle('active', on);
    }

    toggleHammer() {
        if (this.isProcessing) return;
        if (!this.hammerMode && this.ui.coins < Config.HAMMER_COST) {
            this.ui.showToast('Not enough coins');
            return;
        }
        this.setHammer(!this.hammerMode);
        if (!this.hammerMode && this.checkGameOver()) return this.showFullPopup(true);
        if (this.hammerMode) this.ui.showToast('Tap a stack to remove it');
    }

    async useHammer(e) {
        const el = e.target.closest('.hex-slot');
        if (!this.hammerMode || this.isProcessing || !el) return;
        const slot = this.grid.getSlotByElement(el);
        if (!slot.tiles.length) return;
        this.isProcessing = true;
        this.setHammer(false);
        this.ui.updateCoins(-Config.HAMMER_COST);
        await this.grid.clearStack(slot, slot.tiles.length);
        this.saveGame();
        this.isProcessing = false;
    }

    refreshDock() {
        if (this.isProcessing || this.checkGameOver()) return;
        if (this.ui.coins < Config.REFRESH_COST) {
            this.ui.showToast('Not enough coins');
            return;
        }
        this.ui.updateCoins(-Config.REFRESH_COST);
        this.dockState = [null, null, null];
        this.ui.populateDock(this.dockState);
        this.saveGame();
    }

    // Level 1 needs 5 stacks, level 2 needs 10, then 10 more each level
    levelTarget() {
        return this.level === 1 ? 5 : (this.level - 1) * 10;
    }

    countClear() {
        this.clears++;
        if (this.clears >= this.levelTarget()) {
            // Reward: twice the level (level 4 gives 8 coins, level 10 gives 20)
            this.ui.updateCoins(this.level * 2);
            this.completedLevel = this.level;
            this.level++;
            this.clears = 0;
        }
        this.updateGoal();
    }

    updateGoal() {
        document.getElementById('goal-display').textContent =
            `Level ${this.level}: ${this.clears}/${this.levelTarget()} stacks cleared. Best score: ${this.ui.best}`;
    }

    // --- Save / Load ---

    saveGame() {
        const state = {
            score: this.ui.score,
            coins: this.ui.coins,
            clears: this.clears,
            level: this.level,
            dockState: this.dockState,
            gridState: {}
        };
        
        this.grid.slots.forEach((slot, key) => {
            if (slot.tiles.length > 0) {
                state.gridState[key] = slot.tiles;
            }
        });

        localStorage.setItem('hexaPuzzleSave', JSON.stringify(state));
    }

    loadOrStart() {
        const saved = localStorage.getItem('hexaPuzzleSave');
        if (saved) {
            try {
                const state = JSON.parse(saved);
                this.loadGame(state);
                return;
            } catch (e) {
                console.warn('[Game] Failed to load save, starting fresh:', e);
            }
        }
        this.start();
    }

    loadGame(state) {
        this.grid.initGrid();
        this.ui.reset();
        
        // Restore score & coins
        this.ui.score = state.score || 0;
        this.ui.coins = state.coins || 0;
        this.ui.scoreDisplay.innerText = this.ui.score;
        this.ui.coinDisplay.innerText = this.ui.coins;
        
        // Restore grid
        if (state.gridState) {
            for (const [key, tiles] of Object.entries(state.gridState)) {
                const [q, r] = key.split(',').map(Number);
                const slot = this.grid.getSlot(q, r);
                if (slot) {
                    slot.tiles = [...tiles];
                    this.grid.renderStack(slot);
                }
            }
        }
        
        // Restore dock
        this.dockState = state.dockState || [null, null, null];
        for (let i = 0; i < 3; i++) {
            this.ui.renderDockSlot(i, this.dockState[i]);
        }
        
        this.level = state.level || 1;
        this.clears = state.level ? state.clears : 0;
        this.setHammer(false);
        this.updateGoal();
        this.isProcessing = false;
        this.showFullPopup(false);
        if (this.checkGameOver()) this.handleFullBoard();
    }

    start() {
        this.grid.initGrid();
        this.ui.reset();
        this.dockState = [null, null, null];
        this.showFullPopup(false);
        this.hideLevelPopup();
        this.ui.populateDock(this.dockState);
        this.level = 1;
        this.clears = 0;
        this.setHammer(false);
        this.updateGoal();
        this.isProcessing = false;
        localStorage.removeItem('hexaPuzzleSave');
    }

    restart() {
        if (this.isProcessing) return;
        localStorage.removeItem('hexaPuzzleSave');
        this.start();
    }

    async tryPlaceStack(dockIndex, q, r) {
        if (this.isProcessing || this.hammerMode) return false;
        
        const stackData = this.dockState[dockIndex];
        if (!stackData) return false;

        const placed = this.grid.placeStack(q, r, stackData);
        if (placed) {
            this.isProcessing = true;
            this.dockState[dockIndex] = null;
            
            audioManager.play('drop');
            
            // Re-render empty dock slot
            this.ui.renderDockSlot(dockIndex, null);
            
            await this.grid.dropIn(this.grid.getSlot(q, r), this.dropPoint);

            // Process matches and cascades
            await this.processCascades(q, r);

            // Refill empty dock slots
            this.ui.populateDock(this.dockState);
            
            this.updateGoal();

            // Auto-save after each move
            this.saveGame();
            
            this.isProcessing = false;
            this.showLevelPopup();
            if (this.checkGameOver()) this.handleFullBoard();
            return true;
        }
        return false;
    }

    async processCascades(startQ, startR) {
        const queue = [{q: startQ, r: startR}];
        
        while (queue.length > 0) {
            const currentCoords = queue.shift();
            const currentSlot = this.grid.getSlot(currentCoords.q, currentCoords.r);
            
            if (!currentSlot || currentSlot.tiles.length === 0) continue;
            
            let matches = this.grid.findMatches(currentCoords.q, currentCoords.r);
            
            if (matches.length > 0) {
                audioManager.play('merge');
                
                for (let matchSlot of matches) {
                    await this.grid.transferTiles(matchSlot, currentSlot);
                    if (matchSlot.tiles.length > 0) {
                        queue.push({q: matchSlot.q, r: matchSlot.r});
                    }
                }
                // Re-check target slot — its new top may match more neighbors
                queue.push({q: currentSlot.q, r: currentSlot.r});
            }
            
            // Check if current slot is full and ready to clear
            const t = currentSlot.tiles;
            let count = 0;
            while (count < t.length && t[t.length - 1 - count] === t[t.length - 1]) count++;

            if (count >= Config.MAX_STACK_SIZE) {
                audioManager.play('clear');
                
                const slotRect = currentSlot.element.getBoundingClientRect();
                
                this.ui.updateScore(Config.SCORE_PER_CLEAR);
                this.ui.updateCoins(Config.COINS_PER_CLEAR);
                
                this.ui.showFloatingText(
                    slotRect.left + slotRect.width / 2, 
                    slotRect.top + slotRect.height / 2, 
                    `+${Config.COINS_PER_CLEAR} 💰`
                );
                
                await this.grid.clearStack(currentSlot, count);
                this.countClear();
                queue.push({q: currentSlot.q, r: currentSlot.r});
                
                // Re-check neighbors after a clear
                const neighbors = HexMath.getNeighbors(currentSlot.q, currentSlot.r);
                for (const n of neighbors) {
                    const nSlot = this.grid.getSlot(n.q, n.r);
                    if (nSlot && nSlot.tiles.length > 0) {
                        queue.push({q: n.q, r: n.r});
                    }
                }
            }
        }
    }

    checkGameOver() {
        for (const slot of this.grid.slots.values()) {
            if (slot.tiles.length === 0) return false;
        }
        return this.dockState.some(s => s !== null);
    }
}

// Boot the game when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.gameInstance = new Game();
});