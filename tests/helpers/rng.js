export function sequenceRng(values) {
    let i = 0;
    return () => {
        if (i >= values.length) throw new Error('sequenceRng exhausted');
        return values[i++];
    };
}

// mulberry32
export function seededRng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
