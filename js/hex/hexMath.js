class HexMath {
    // Convert axial (q, r) to pixel coordinates — FLAT-TOP hexagon layout
    // flat-top: width = size*2, height = size*sqrt(3)
    // x = size * 3/2 * q
    // y = size * sqrt(3) * (r + q/2)
    static axialToPixel(q, r) {
        const size = Config.HEX_SIZE;
        const x = size * 1.5 * q;
        const y = size * Math.sqrt(3) * (r + q / 2);
        return { x, y };
    }

    // 6 neighbors in axial coords (flat-top orientation)
    static getNeighbors(q, r) {
        return [
            { q: q + 1, r: r },
            { q: q + 1, r: r - 1 },
            { q: q,     r: r - 1 },
            { q: q - 1, r: r },
            { q: q - 1, r: r + 1 },
            { q: q,     r: r + 1 }
        ];
    }

    // Generate a hexagonal grid of given radius
    static generateGrid(radius) {
        let grid = [];
        for (let q = -radius; q <= radius; q++) {
            let r1 = Math.max(-radius, -q - radius);
            let r2 = Math.min(radius, -q + radius);
            for (let r = r1; r <= r2; r++) {
                grid.push({ q, r });
            }
        }
        return grid;
    }

    // Distance between two axial coordinates
    static distance(q1, r1, q2, r2) {
        return (Math.abs(q1 - q2) + Math.abs(q1 + r1 - q2 - r2) + Math.abs(r1 - r2)) / 2;
    }
}