class AudioManager {
    constructor() {
        this.enabled = true;
        this.ctx = null; // Lazy-init AudioContext (requires user gesture)
    }

    getContext() {
        if (!this.ctx) {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        }
        return this.ctx;
    }

    toggle() {
        this.enabled = !this.enabled;
        return this.enabled;
    }

    play(soundName) {
        if (!this.enabled) return;

        try {
            const ctx = this.getContext();
            if (ctx.state === 'suspended') ctx.resume();

            switch (soundName) {
                case 'drop':
                    this._playTone(ctx, 440, 0.08, 'sine', 0.3);    // A4 short blip
                    this._playTone(ctx, 554, 0.08, 'sine', 0.3, 0.06); // C#5
                    break;
                case 'merge':
                    this._playTone(ctx, 523, 0.12, 'triangle', 0.25);   // C5
                    this._playTone(ctx, 659, 0.12, 'triangle', 0.25, 0.08); // E5
                    this._playTone(ctx, 784, 0.15, 'triangle', 0.3, 0.16);  // G5
                    break;
                case 'clear':
                    // Ascending arpeggio celebration
                    this._playTone(ctx, 523, 0.1, 'sine', 0.3);
                    this._playTone(ctx, 659, 0.1, 'sine', 0.3, 0.08);
                    this._playTone(ctx, 784, 0.1, 'sine', 0.3, 0.16);
                    this._playTone(ctx, 1047, 0.2, 'sine', 0.35, 0.24);
                    break;
                case 'error':
                    this._playTone(ctx, 200, 0.2, 'sawtooth', 0.15);
                    this._playTone(ctx, 150, 0.3, 'sawtooth', 0.15, 0.15);
                    break;
                case 'snap':
                    this._playTone(ctx, 300, 0.05, 'square', 0.1);
                    break;
            }
        } catch (e) {
            // Silently fail — audio is optional
        }
    }

    _playTone(ctx, frequency, duration, type = 'sine', volume = 0.3, delay = 0) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(frequency, ctx.currentTime + delay);

        gain.gain.setValueAtTime(0, ctx.currentTime + delay);
        gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + delay + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + duration + 0.01);
    }
}

// Global instance
const audioManager = new AudioManager();
