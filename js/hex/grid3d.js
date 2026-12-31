// 3D board (Three.js). Game logic stays in Grid; only the drawing changes.
const TILE_COLORS = { orange: 0xff8800, blue: 0x1f66ff, green: 0x2ecc2e,
    purple: 0x9f35ee, yellow: 0xffcc00, red: 0xee2222 };
const GLASS_H = 62, BASE_H = 4;

const tween = (ms, delay, step) => new Promise(done => {
    const start = performance.now() + delay;
    const frame = now => {
        const p = Math.min(1, Math.max(0, (now - start) / ms));
        step(p);
        p < 1 ? requestAnimationFrame(frame) : done();
    };
    requestAnimationFrame(frame);
});

class Grid3D extends Grid {
    setup() {
        this.scene = new THREE.Scene();
        this.scene.add(new THREE.HemisphereLight(0xffffff, 0x334066, 0.85));
        const sun = new THREE.DirectionalLight(0xffffff, 0.55);
        sun.position.set(-200, 500, 250);
        this.scene.add(sun);
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.domElement.className = 'board-canvas';

        const hex = (r, h, open) =>
            new THREE.CylinderGeometry(r, r, h, 6, 1, open, Math.PI / 6);
        this.tileGeo = hex(41, 1, false);
        this.wallGeo = hex(49, GLASS_H, true);
        this.edgeGeo = new THREE.EdgesGeometry(this.wallGeo);
        this.baseGeo = hex(49, BASE_H, false);
        this.glass = opacity => new THREE.MeshPhongMaterial({ color: 0xaaccff,
            transparent: true, opacity, shininess: 120, specular: 0xffffff,
            side: THREE.DoubleSide, depthWrite: false });
        this.materials = {};
        for (const [name, color] of Object.entries(TILE_COLORS)) {
            this.materials[name] = new THREE.MeshPhongMaterial({ color, shininess: 60 });
        }
        this.labels = {};
        this.cells = new THREE.Group();
        this.scene.add(this.cells);

        const loop = () => {
            this.slots.forEach(slot => {
                const list = slot.element.classList;
                const near = list.contains('slot-closest');
                slot.wall.material.opacity = near ? 0.45 : list.contains('slot-valid') ? 0.2 : 0.13;
                slot.line.material.color.setHex(near ? 0xffffff : 0x8fa6e0);
            });
            this.renderer.render(this.scene, this.camera);
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }

    initGrid() {
        super.initGrid();
        if (!this.renderer) this.setup();
        this.cells.clear();
        this.container.classList.add('three');

        const w = parseFloat(this.container.style.width) + 24;
        const h = parseFloat(this.container.style.height) + 24;
        this.camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 3000);
        this.camera.position.set(0, 830, 500);
        this.camera.lookAt(0, GLASS_H / 2, 0);
        this.camera.updateMatrixWorld();
        this.renderer.setSize(w, h);
        this.container.appendChild(this.renderer.domElement);

        this.slots.forEach(slot => {
            const { x, y: z } = HexMath.axialToPixel(slot.q, slot.r);
            slot.pos = new THREE.Vector3(x, 0, z);
            const cell = new THREE.Group();
            cell.position.copy(slot.pos);

            const base = new THREE.Mesh(this.baseGeo,
                new THREE.MeshPhongMaterial({ color: 0x1b2340 }));
            base.position.y = BASE_H / 2;
            slot.wall = new THREE.Mesh(this.wallGeo, this.glass(0.13));
            slot.line = new THREE.LineSegments(this.edgeGeo,
                new THREE.LineBasicMaterial({ color: 0x8fa6e0, transparent: true, opacity: 0.75 }));
            slot.wall.position.y = slot.line.position.y = GLASS_H / 2;
            slot.wall.renderOrder = 2;
            slot.stack = new THREE.Group();
            cell.add(base, slot.stack, slot.wall, slot.line);
            this.cells.add(cell);

            // Move the invisible DOM cell (used for drop and tap) onto the 3D cell
            const p = new THREE.Vector3(x, GLASS_H / 2, z).project(this.camera);
            slot.element.style.left = `${(p.x + 1) / 2 * w - 12}px`;
            slot.element.style.top = `${(1 - p.y) / 2 * h - 12}px`;
        });
    }

    // Tiles get thinner as a stack grows, so it never leaves the glass
    tileHeight(total) { return Math.min(9, 54 / total); }

    tileY(index, total) { return BASE_H + (index + 0.5) * this.tileHeight(total); }

    makeTile(color, total) {
        const tile = new THREE.Mesh(this.tileGeo, this.materials[color]);
        tile.scale.y = this.tileHeight(total) * 0.82;
        return tile;
    }

    label(count) {
        if (!this.labels[count]) {
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const g = c.getContext('2d');
            g.font = '800 44px Outfit, sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = '#fff';
            g.shadowColor = '#000';
            g.shadowBlur = 6;
            g.fillText(count, 32, 34);
            this.labels[count] = new THREE.SpriteMaterial({
                map: new THREE.CanvasTexture(c), depthTest: false });
        }
        const sprite = new THREE.Sprite(this.labels[count]);
        sprite.scale.set(34, 34, 1);
        sprite.renderOrder = 3;
        return sprite;
    }

    renderStack(slot) {
        slot.stack.clear();
        const total = slot.tiles.length;
        if (!total) return;
        slot.tiles.forEach((color, i) => {
            const tile = this.makeTile(color, total);
            tile.position.y = this.tileY(i, total);
            slot.stack.add(tile);
        });
        let count = 1;
        while (count < total && slot.tiles[total - 1 - count] === slot.tiles[total - 1]) count++;
        const sprite = this.label(count);
        sprite.position.y = this.tileY(total - 1, total) + 8;
        slot.stack.add(sprite);
    }

    // Glide from where the stack was released, then lower it into the glass
    async dropIn(slot, point) {
        const rect = slot.element.getBoundingClientRect();
        const scale = rect.width / Config.HEX_WIDTH;
        const lift = 110;
        const dx = point ? (point.x - rect.left - rect.width / 2) / scale : 0;
        const dz = point ? (point.y - rect.top - rect.height / 2) / scale / 0.86 + lift * 0.6 : 0;
        const ease = p => p * p * (3 - 2 * p);
        slot.stack.position.set(dx, lift, dz);
        await tween(480, 0, p => {
            const across = 1 - ease(Math.min(1, p / 0.55));
            const down = 1 - ease(Math.max(0, (p - 0.4) / 0.6));
            slot.stack.position.set(dx * across, lift * down, dz * across);
        });
    }

    async transferTiles(source, target) {
        const color = source.tiles[source.tiles.length - 1];
        let n = 0;
        while (n < source.tiles.length && source.tiles[source.tiles.length - 1 - n] === color) n++;

        const sourceTotal = source.tiles.length;
        const newTotal = target.tiles.length + n;
        source.tiles.splice(-n);
        this.renderStack(source);

        const dir = target.pos.clone().sub(source.pos);
        const axis = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
        const flying = [];
        const flights = Array.from({ length: n }, (_, k) => {
            const tile = this.makeTile(color, sourceTotal);
            const fromY = this.tileY(sourceTotal - 1 - k, sourceTotal);
            const toY = this.tileY(target.tiles.length + k, newTotal);
            tile.position.set(source.pos.x, fromY, source.pos.z);
            this.cells.add(tile);
            flying.push(tile);
            return tween(420, k * 90, p => {
                const e = p * p * (3 - 2 * p);
                tile.position.lerpVectors(source.pos, target.pos, e);
                tile.position.y = fromY + (toY - fromY) * e + Math.sin(Math.PI * e) * 90;
                tile.quaternion.setFromAxisAngle(axis, -Math.PI * e);
            });
        });
        await Promise.all(flights);
        this.cells.remove(...flying);
        for (let k = 0; k < n; k++) target.tiles.push(color);
        this.renderStack(target);
    }

    async clearStack(slot, count) {
        const tiles = slot.stack.children.filter(o => o.isMesh).slice(-count);
        const sizes = tiles.map(t => t.scale.clone());
        await tween(400, 0, p => tiles.forEach((t, i) =>
            t.scale.copy(sizes[i]).multiplyScalar(1 - p)));
        slot.tiles.splice(-count);
        this.renderStack(slot);
    }
}
