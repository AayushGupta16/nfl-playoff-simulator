// Mulberry32 with an independent stream for each forecast and calibration.
export function seededRandom(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// Each season gets a reproducible stream regardless of its position in a worker chunk.
export function seasonDrawSeed(seed: number, iteration: number) {
    return (seed + Math.imul(iteration, 0x9e3779b9)) | 0;
}
